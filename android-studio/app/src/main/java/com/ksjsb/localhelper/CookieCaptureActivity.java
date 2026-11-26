package com.ksjsb.localhelper;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 内置快手网页登录与全域名 HttpOnly Cookie 自动嗅探提取页
 */
public class CookieCaptureActivity extends Activity {
    public static final String EXTRA_INIT_URL = "init_url";
    public static final String EXTRA_CAPTURED_COOKIES = "captured_cookies";

    private static final String[] KS_DOMAINS = new String[]{
            "https://passport.kuaishou.com",
            "https://nebula.kuaishou.com",
            "https://id.kuaishou.com",
            "https://www.kuaishou.com",
            "https://m.kuaishou.com",
            "https://api.e.kuaishou.com",
            "https://encourage.kuaishou.com",
            "https://gifshow.com",
            "https://www.gifshow.com",
            "https://ksapisrv.com",
            "https://apissl.ksapisrv.com"
    };

    private static final String URL_LOGIN = "https://passport.kuaishou.com/pc/account/login/?sid=kuaishou.server.webday7&callback=https%3A%2F%2Fwww.kuaishou.com%2Frest%2Finfra%2Fsts&redirectURL=https%3A%2F%2Fwww.kuaishou.com%2F";
    private static final String URL_EARN = "https://nebula.kuaishou.com/nebula/task/earning?layoutType=4&hyId=nebula_earning_ug_cdn&source=bottom_guide_second";
    private static final String URL_MOBILE = "https://m.kuaishou.com/";

    private boolean hasNotifiedSuccess = false;

    private static final String UA_MOBILE_CHROME =
            "Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.6167.212 Mobile Safari/537.36";
    private static final String UA_NEBULA_WEBVIEW =
            "Mozilla/5.0 (Linux; Android 12; MI 8 Lite Build/QKQ1.190910.002; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/121.0.6167.212 KsWebView/1.8.121.896 Mobile Safari/537.36 Yoda/3.2.17-rc2 ksNebula/13.9.30.10756";

    private WebView loginWebView;
    private TextView statusLabel;
    private Button btnTabLogin;
    private Button btnTabEarn;
    private Button btnTabMobile;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private String latestCookies = "";

    private final Runnable pollTask = new Runnable() {
        @Override
        public void run() {
            refreshCookieStatus();
            handler.postDelayed(this, 1500);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            window.setStatusBarColor(Color.parseColor("#0F172A"));
            window.setNavigationBarColor(Color.parseColor("#0F172A"));
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#0F172A"));

        // 顶部控制栏
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.VERTICAL);
        topBar.setBackgroundColor(Color.parseColor("#1E293B"));
        int pad = dp(10);
        topBar.setPadding(pad, pad, pad, pad);

        // 第一行：等高单行入口切换 + 返回按钮
        LinearLayout tabRow = new LinearLayout(this);
        tabRow.setOrientation(LinearLayout.HORIZONTAL);
        tabRow.setGravity(Gravity.CENTER_VERTICAL);

        btnTabLogin = makeSmallBtn("1.快手登录", "#FF6A00", "#FFFFFF", v -> loadTarget(URL_LOGIN, 0));
        btnTabEarn = makeSmallBtn("2.极速版任务", "#334155", "#F8FAFC", v -> loadTarget(URL_EARN, 1));
        btnTabMobile = makeSmallBtn("3.触屏首页", "#334155", "#F8FAFC", v -> loadTarget(URL_MOBILE, 2));
        Button btnBack = makeSmallBtn("✕ 返回", "#475569", "#CBD5E1", v -> finish());

        tabRow.addView(btnTabLogin, weightParam(1, dp(6)));
        tabRow.addView(btnTabEarn, weightParam(1, dp(6)));
        tabRow.addView(btnTabMobile, weightParam(1, dp(6)));
        tabRow.addView(btnBack, wrapParam(0));

        topBar.addView(tabRow, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        // 第二行：嗅探状态 + 清空缓存 + 一键提取
        LinearLayout actionRow = new LinearLayout(this);
        actionRow.setOrientation(LinearLayout.HORIZONTAL);
        actionRow.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams actionLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        actionLp.topMargin = dp(8);

        statusLabel = new TextView(this);
        statusLabel.setTextColor(Color.parseColor("#FBBF24"));
        statusLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        statusLabel.setSingleLine(true);
        statusLabel.setEllipsize(TextUtils.TruncateAt.END);
        statusLabel.setText("● 请在下方登录快手，自动嗅探 HttpOnly Cookie...");

        LinearLayout.LayoutParams statusLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        statusLp.rightMargin = dp(8);
        actionRow.addView(statusLabel, statusLp);

        actionRow.addView(makeSmallBtn("清缓存", "#334155", "#E2E8F0", v -> clearAllCookies()), wrapParam(dp(6)));
        actionRow.addView(makeSmallBtn("✅ 提取填入", "#22C55E", "#052E16", v -> finishAndReturnCookies()), wrapParam(0));

        topBar.addView(actionRow, actionLp);
        root.addView(topBar, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        // 登录 WebView
        loginWebView = new WebView(this);
        WebSettings ws = loginWebView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setLoadWithOverviewMode(true);
        ws.setUseWideViewPort(true);
        ws.setSupportZoom(true);
        ws.setBuiltInZoomControls(false);
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        ws.setUserAgentString(UA_MOBILE_CHROME);

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            cm.setAcceptThirdPartyCookies(loginWebView, true);
        }

        loginWebView.setWebChromeClient(new WebChromeClient());
        loginWebView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null) {
                    String scheme = uri.getScheme();
                    // 拦截快手拉起外部 App 的自定义协议（kwai://、ksnebula://、intent://），防止 ERR_UNKNOWN_URL_SCHEME 白屏
                    if (scheme != null && !"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) {
                        return true;
                    }
                }
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                refreshCookieStatus();
            }
        });

        root.addView(loginWebView, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
        setContentView(root);

        String initUrl = getIntent() != null ? getIntent().getStringExtra(EXTRA_INIT_URL) : null;
        if (initUrl == null || initUrl.isEmpty() || initUrl.contains("/pass/kuaishou/login/passToken") || (initUrl.contains("passport.kuaishou.com") && !initUrl.contains("callback="))) {
            initUrl = URL_LOGIN;
        }
        int activeIdx = initUrl.contains("nebula.kuaishou.com") ? 1 : (initUrl.contains("m.kuaishou.com") ? 2 : 0);
        loadTarget(initUrl, activeIdx);
        handler.postDelayed(pollTask, 1200);
    }

    private void loadTarget(String url, int activeIdx) {
        if (loginWebView == null) return;
        // 极速版任务页需要 ksNebula UA，普通通行证/触屏登录页使用标准 Chrome 移动端 UA 渲染更稳定
        if (url.contains("nebula.kuaishou.com")) {
            loginWebView.getSettings().setUserAgentString(UA_NEBULA_WEBVIEW);
        } else {
            loginWebView.getSettings().setUserAgentString(UA_MOBILE_CHROME);
        }
        updateTabStyle(btnTabLogin, activeIdx == 0);
        updateTabStyle(btnTabEarn, activeIdx == 1);
        updateTabStyle(btnTabMobile, activeIdx == 2);
        loginWebView.loadUrl(url);
    }

    private void updateTabStyle(Button btn, boolean active) {
        if (btn == null) return;
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor(active ? "#FF6A00" : "#334155"));
        bg.setCornerRadius(dp(6));
        btn.setBackground(bg);
        btn.setTextColor(Color.parseColor(active ? "#FFFFFF" : "#CBD5E1"));
    }

    public static String collectAllKuaishouCookies() {
        CookieManager cm = CookieManager.getInstance();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            cm.flush();
        }
        Map<String, String> map = new LinkedHashMap<>();
        for (String domain : KS_DOMAINS) {
            String raw = cm.getCookie(domain);
            if (raw == null || raw.isEmpty()) continue;
            String[] parts = raw.split(";");
            for (String p : parts) {
                int eq = p.indexOf('=');
                if (eq > 0) {
                    String k = p.substring(0, eq).trim();
                    String v = p.substring(eq + 1).trim();
                    if (!k.isEmpty() && !v.isEmpty()) {
                        map.put(k, v);
                    }
                }
            }
        }
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, String> e : map.entrySet()) {
            if (sb.length() > 0) sb.append("; ");
            sb.append(e.getKey()).append("=").append(e.getValue());
        }
        return sb.toString();
    }

    private String snifferStorageSalt = "";

    private void sniffWebStorageSalt() {
        if (loginWebView == null) return;
        String js = "(function(){try{"
                + "var keys=['kuaishou.api_client_salt','kuaishou.nebula_client_salt','token_client_salt','client_salt','salt','ssecurity'];"
                + "for(var i=0;i<keys.length;i++){"
                + "var v=localStorage.getItem(keys[i])||sessionStorage.getItem(keys[i]);"
                + "if(v)return v;"
                + "}"
                + "for(var j=0;j<localStorage.length;j++){"
                + "var k=localStorage.key(j)||'';"
                + "if(k.toLowerCase().indexOf('salt')!==-1||k.toLowerCase().indexOf('ssecurity')!==-1){"
                + "var val=localStorage.getItem(k);if(val&&val.length>=16&&val.length<=64)return val;"
                + "}"
                + "}"
                + "}catch(e){}return '';})();";
        loginWebView.evaluateJavascript(js, value -> {
            if (value != null) {
                String clean = value.replace("\"", "").trim();
                if (!clean.isEmpty() && !"null".equalsIgnoreCase(clean)) {
                    snifferStorageSalt = clean;
                }
            }
        });
    }

    private void refreshCookieStatus() {
        sniffWebStorageSalt();
        latestCookies = collectAllKuaishouCookies();
        if (!snifferStorageSalt.isEmpty() && !latestCookies.contains("client_salt=")) {
            latestCookies = latestCookies + (latestCookies.isEmpty() ? "" : "; ") + "client_salt=" + snifferStorageSalt;
        }
        boolean hasToken = latestCookies.contains("kuaishou.api_st=")
                || latestCookies.contains("kuaishou.server.webday7_st=")
                || latestCookies.contains("kuaishou.server.web_st=")
                || latestCookies.contains("passToken=")
                || latestCookies.contains("kuaishou.nebula.at=")
                || latestCookies.contains("userId=");
        if (hasToken) {
            statusLabel.setTextColor(Color.parseColor("#4ADE80"));
            statusLabel.setText("● 已捕获登录凭证与Salt种子！点击右侧「提取填入」即可");
            if (!hasNotifiedSuccess) {
                hasNotifiedSuccess = true;
                Toast.makeText(this, "✅ 登录凭证与Salt已就绪，请点击右上角「提取填入」", Toast.LENGTH_SHORT).show();
            }
        } else {
            hasNotifiedSuccess = false;
            statusLabel.setTextColor(Color.parseColor("#FBBF24"));
            statusLabel.setText("● 请在下方登录快手，自动嗅探 Cookie 与 Salt...");
        }
    }

    private void clearAllCookies() {
        snifferStorageSalt = "";
        CookieManager cm = CookieManager.getInstance();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            cm.removeAllCookies(value -> {
                cm.flush();
                latestCookies = "";
                refreshCookieStatus();
                if (loginWebView != null) loginWebView.reload();
                Toast.makeText(this, "已清空登录缓存，可切换新号登录", Toast.LENGTH_SHORT).show();
            });
        }
    }

    private void finishAndReturnCookies() {
        latestCookies = collectAllKuaishouCookies();
        if (!snifferStorageSalt.isEmpty() && !latestCookies.contains("client_salt=")) {
            latestCookies = latestCookies + (latestCookies.isEmpty() ? "" : "; ") + "client_salt=" + snifferStorageSalt;
        }
        if (latestCookies.isEmpty()) {
            Toast.makeText(this, "当前尚未检测到快手 Cookie，请先登录", Toast.LENGTH_SHORT).show();
            return;
        }
        Intent data = new Intent();
        data.putExtra(EXTRA_CAPTURED_COOKIES, latestCookies);
        setResult(RESULT_OK, data);
        finish();
    }

    private Button makeSmallBtn(String text, String bgHex, String fgHex, View.OnClickListener listener) {
        Button btn = new Button(this);
        btn.setText(text);
        btn.setAllCaps(false);
        btn.setSingleLine(true);
        btn.setEllipsize(TextUtils.TruncateAt.END);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        btn.setTypeface(Typeface.DEFAULT_BOLD);
        btn.setTextColor(Color.parseColor(fgHex));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor(bgHex));
        bg.setCornerRadius(dp(6));
        btn.setBackground(bg);
        btn.setMinHeight(0);
        btn.setMinimumHeight(0);
        btn.setMinWidth(0);
        btn.setMinimumWidth(0);
        btn.setPadding(dp(8), dp(7), dp(8), dp(7));
        btn.setOnClickListener(listener);
        return btn;
    }

    private LinearLayout.LayoutParams weightParam(float weight, int rightMargin) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, dp(34), weight);
        lp.rightMargin = rightMargin;
        return lp;
    }

    private LinearLayout.LayoutParams wrapParam(int rightMargin) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(34));
        lp.rightMargin = rightMargin;
        return lp;
    }

    private int dp(float val) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, val, getResources().getDisplayMetrics()));
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (loginWebView != null) {
            loginWebView.destroy();
            loginWebView = null;
        }
        super.onDestroy();
    }
}
