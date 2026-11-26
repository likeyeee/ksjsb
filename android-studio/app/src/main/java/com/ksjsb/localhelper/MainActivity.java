package com.ksjsb.localhelper;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.MimeTypeMap;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONObject;

import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * 应用主容器 Activity：
 * 通过虚拟安全域 https://kslocal.app/ 托管本地编译后的 Vue 3 资产（assets/www），
 * 确保 ES Module、localStorage 本地持久化、剪贴板与防息屏定时器完美运行。
 */
public class MainActivity extends Activity {
    private static final int REQ_COOKIE_CAPTURE = 1001;
    private static final String APP_ORIGIN_HOST = "kslocal.app";
    private static final String ENTRY_URL = "https://kslocal.app/index.html";

    private KeepAliveWebView webView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            window.setStatusBarColor(Color.parseColor("#0F172A"));
            window.setNavigationBarColor(Color.parseColor("#1E293B"));
        }

        requestNotificationPermissionIfNeeded();

        FrameLayout container = new FrameLayout(this);
        container.setBackgroundColor(Color.parseColor("#0F172A"));

        webView = new KeepAliveWebView(this);
        webView.setBackgroundColor(Color.parseColor("#0F172A"));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setTextZoom(100);
        settings.setMediaPlaybackRequiresUserGesture(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        }

        webView.addJavascriptInterface(new KsNativeBridge(this), "KsNativeBridge");
        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && APP_ORIGIN_HOST.equalsIgnoreCase(uri.getHost())) {
                    String path = uri.getPath();
                    if (path == null || path.isEmpty() || "/".equals(path)) {
                        path = "/index.html";
                    }
                    String assetPath = "www" + path;
                    try {
                        InputStream is = getAssets().open(assetPath);
                        String mime = guessMimeType(path);
                        WebResourceResponse response = new WebResourceResponse(mime, "UTF-8", is);
                        Map<String, String> headers = new HashMap<>();
                        headers.put("Access-Control-Allow-Origin", "*");
                        headers.put("Cache-Control", "no-cache");
                        response.setResponseHeaders(headers);
                        return response;
                    } catch (Exception ignored) {
                    }
                }
                return super.shouldInterceptRequest(view, request);
            }
        });

        container.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
        setContentView(container);

        webView.loadUrl(ENTRY_URL);
    }

    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 2001);
            }
        }
    }

    private String guessMimeType(String path) {
        String lower = path.toLowerCase();
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        if (lower.endsWith(".ttf")) return "font/ttf";
        String ext = MimeTypeMap.getFileExtensionFromUrl(path);
        String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        return mime != null ? mime : "application/octet-stream";
    }

    public void deliverHttpCallback(final String reqId, final String payloadJson) {
        runOnUiThread(() -> {
            if (webView == null) return;
            String js = "window.__onKsHttpCallback && window.__onKsHttpCallback("
                    + JSONObject.quote(reqId) + ","
                    + JSONObject.quote(payloadJson) + ");";
            webView.evaluateJavascript(js, null);
        });
    }

    public void launchCookieCapture(final String initUrl) {
        runOnUiThread(() -> {
            Intent intent = new Intent(MainActivity.this, CookieCaptureActivity.class);
            intent.putExtra(CookieCaptureActivity.EXTRA_INIT_URL, initUrl);
            startActivityForResult(intent, REQ_COOKIE_CAPTURE);
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_COOKIE_CAPTURE && resultCode == RESULT_OK && data != null) {
            final String ck = data.getStringExtra(CookieCaptureActivity.EXTRA_CAPTURED_COOKIES);
            if (ck != null && !ck.isEmpty() && webView != null) {
                String js = "window.__onKsCookieCaptured && window.__onKsCookieCaptured("
                        + JSONObject.quote(ck) + ");";
                webView.evaluateJavascript(js, null);
            }
        }
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && webView != null && webView.canGoBack()) {
            webView.goBack();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }
}
