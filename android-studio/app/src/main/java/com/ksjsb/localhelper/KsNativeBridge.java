package com.ksjsb.localhelper;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;

import org.json.JSONObject;

import java.net.InetSocketAddress;
import java.net.PasswordAuthentication;
import java.net.Proxy;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.util.Iterator;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

import okhttp3.Headers;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * 注入前端 window.KsNativeBridge 的原生能力总桥：
 * 1. 基于 OkHttp3 的全头部无限制 HTTP 请求（支持 Cookie/Origin/Referer/Host/kaw/kas 与 SOCKS5 代理）
 * 2. 前台保活服务控制、电池优化白名单检测与系统授权弹窗跳转
 * 3. 原生 CookieManager 读取与登录提取窗口拉起
 */
public class KsNativeBridge {
    private final MainActivity activity;
    private final ExecutorService httpPool = Executors.newFixedThreadPool(12);
    private final OkHttpClient baseHttpClient;

    public KsNativeBridge(MainActivity activity) {
        this.activity = activity;
        this.baseHttpClient = createTrustAllClient(30000);
    }

    private static OkHttpClient createTrustAllClient(long timeoutMs) {
        try {
            X509TrustManager trustAll = new X509TrustManager() {
                @Override
                public void checkClientTrusted(X509Certificate[] chain, String authType) {}

                @Override
                public void checkServerTrusted(X509Certificate[] chain, String authType) {}

                @Override
                public X509Certificate[] getAcceptedIssuers() {
                    return new X509Certificate[0];
                }
            };
            SSLContext sslContext = SSLContext.getInstance("TLS");
            sslContext.init(null, new TrustManager[]{trustAll}, new SecureRandom());

            return new OkHttpClient.Builder()
                    .sslSocketFactory(sslContext.getSocketFactory(), trustAll)
                    .hostnameVerifier((hostname, session) -> true)
                    .connectTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                    .readTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                    .writeTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                    .followRedirects(true)
                    .followSslRedirects(true)
                    .retryOnConnectionFailure(true)
                    .build();
        } catch (Exception e) {
            return new OkHttpClient.Builder()
                    .connectTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                    .readTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                    .build();
        }
    }

    @JavascriptInterface
    public void httpRequest(final String reqId, final String configJson) {
        httpPool.execute(() -> {
            JSONObject result = new JSONObject();
            try {
                JSONObject cfg = new JSONObject(configJson);
                String url = cfg.optString("url", "");
                String method = cfg.optString("method", "GET").toUpperCase();
                String bodyStr = cfg.optString("body", "");
                long timeout = cfg.optLong("timeout", 30000L);
                String proxyCfg = cfg.optString("proxy", "").trim();
                JSONObject headersJson = cfg.optJSONObject("headers");

                OkHttpClient.Builder clientBuilder = baseHttpClient.newBuilder()
                        .connectTimeout(timeout, TimeUnit.MILLISECONDS)
                        .readTimeout(timeout, TimeUnit.MILLISECONDS)
                        .writeTimeout(timeout, TimeUnit.MILLISECONDS);

                // 兼容原脚本 socks5://user:pass@host:port 或 万安 ip|port|user|pass 代理格式
                applyOptionalSocksProxy(clientBuilder, proxyCfg);

                Headers.Builder hb = new Headers.Builder();
                String contentType = "application/x-www-form-urlencoded; charset=UTF-8";
                if (headersJson != null) {
                    Iterator<String> keys = headersJson.keys();
                    while (keys.hasNext()) {
                        String k = keys.next();
                        String v = headersJson.optString(k, "");
                        if (k != null && !k.isEmpty()) {
                            hb.addUnsafeNonAscii(k, v);
                            if ("content-type".equalsIgnoreCase(k) && !v.isEmpty()) {
                                contentType = v;
                            }
                        }
                    }
                }

                Request.Builder rb = new Request.Builder()
                        .url(url)
                        .headers(hb.build());

                if ("GET".equals(method) || "HEAD".equals(method)) {
                    rb.method(method, null);
                } else {
                    RequestBody reqBody = RequestBody.create(
                            bodyStr != null ? bodyStr : "",
                            MediaType.parse(contentType)
                    );
                    rb.method(method, reqBody);
                }

                try (Response resp = clientBuilder.build().newCall(rb.build()).execute()) {
                    ResponseBody respBody = resp.body();
                    String respText = respBody != null ? respBody.string() : "";
                    JSONObject respHeaders = new JSONObject();
                    for (String name : resp.headers().names()) {
                        respHeaders.put(name, resp.header(name));
                    }
                    result.put("ok", true);
                    result.put("status", resp.code());
                    result.put("headers", respHeaders);
                    result.put("data", respText);
                }
            } catch (Throwable err) {
                try {
                    result.put("ok", false);
                    result.put("error", err.getMessage() != null ? err.getMessage() : err.toString());
                } catch (Exception ignored) {
                }
            }

            final String payload = result.toString();
            activity.deliverHttpCallback(reqId, payload);
        });
    }

    private void applyOptionalSocksProxy(OkHttpClient.Builder builder, String proxyStr) {
        if (proxyStr == null || proxyStr.isEmpty()) return;
        try {
            if (proxyStr.contains("|")) {
                String[] parts = proxyStr.split("\\|");
                if (parts.length >= 2) {
                    String host = parts[0].trim();
                    int port = Integer.parseInt(parts[1].trim());
                    builder.proxy(new Proxy(Proxy.Type.SOCKS, new InetSocketAddress(host, port)));
                    if (parts.length >= 4) {
                        final String user = parts[2].trim();
                        final String pass = parts[3].trim();
                        java.net.Authenticator.setDefault(new java.net.Authenticator() {
                            @Override
                            protected PasswordAuthentication getPasswordAuthentication() {
                                return new PasswordAuthentication(user, pass.toCharArray());
                            }
                        });
                    }
                }
            } else if (proxyStr.startsWith("socks")) {
                Uri uri = Uri.parse(proxyStr);
                String host = uri.getHost();
                int port = uri.getPort();
                if (host != null && port > 0) {
                    builder.proxy(new Proxy(Proxy.Type.SOCKS, new InetSocketAddress(host, port)));
                }
            }
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public void startKeepAliveService(String title, String content) {
        Intent intent = new Intent(activity, KeepAliveService.class);
        intent.putExtra(KeepAliveService.EXTRA_TITLE, title);
        intent.putExtra(KeepAliveService.EXTRA_CONTENT, content);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            activity.startForegroundService(intent);
        } else {
            activity.startService(intent);
        }
    }

    @JavascriptInterface
    public void updateNotification(String title, String content) {
        startKeepAliveService(title, content);
    }

    @JavascriptInterface
    public void stopKeepAliveService() {
        Intent intent = new Intent(activity, KeepAliveService.class);
        activity.stopService(intent);
    }

    @JavascriptInterface
    public boolean isIgnoringBatteryOptimizations() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        PowerManager pm = (PowerManager) activity.getSystemService(Context.POWER_SERVICE);
        return pm != null && pm.isIgnoringBatteryOptimizations(activity.getPackageName());
    }

    @JavascriptInterface
    public void requestIgnoreBatteryOptimizations() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                intent.setData(Uri.parse("package:" + activity.getPackageName()));
                activity.startActivity(intent);
            } catch (Throwable e) {
                openAppDetailSettings();
            }
        }
    }

    @JavascriptInterface
    public void openAppDetailSettings() {
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.fromParts("package", activity.getPackageName(), null));
            activity.startActivity(intent);
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public void openCookieLogin(String initUrl) {
        activity.launchCookieCapture(initUrl);
    }

    @JavascriptInterface
    public String getKuaishouCookies() {
        return CookieCaptureActivity.collectAllKuaishouCookies();
    }

    @JavascriptInterface
    public void clearKuaishouCookies() {
        CookieManager cm = CookieManager.getInstance();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            cm.removeAllCookies(v -> cm.flush());
        }
    }

    @JavascriptInterface
    public void openExternalUrl(String url) {
        if (url == null || url.trim().isEmpty()) return;
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url.trim()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(intent);
        } catch (Throwable ignored) {
        }
    }

    @JavascriptInterface
    public boolean isAppInstalled(String packageName) {
        if (packageName == null || packageName.trim().isEmpty()) return false;
        try {
            activity.getPackageManager().getPackageInfo(packageName.trim(), 0);
            return true;
        } catch (Throwable e) {
            return false;
        }
    }

    @JavascriptInterface
    public boolean launchExternalApp(String packageName) {
        if (packageName == null || packageName.trim().isEmpty()) return false;
        try {
            Intent launchIntent = activity.getPackageManager().getLaunchIntentForPackage(packageName.trim());
            if (launchIntent != null) {
                launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(launchIntent);
                return true;
            }
        } catch (Throwable ignored) {
        }
        return false;
    }
}
