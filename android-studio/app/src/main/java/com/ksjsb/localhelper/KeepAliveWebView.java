package com.ksjsb.localhelper;

import android.content.Context;
import android.view.View;
import android.webkit.WebView;

/**
 * 防息屏降频 WebView：
 * 当手机锁屏或切换后台时，阻止 Chromium 内核将窗口可见性置为 GONE，
 * 从而保证 JS 层的每日定时轮询器 (scheduler.js) 与广告观看延迟计时器 (setTimeout) 全速准点运行。
 */
public class KeepAliveWebView extends WebView {
    private static volatile boolean preventBackgroundThrottle = true;

    public KeepAliveWebView(Context context) {
        super(context);
    }

    public static void setPreventBackgroundThrottle(boolean enable) {
        preventBackgroundThrottle = enable;
    }

    @Override
    protected void onWindowVisibilityChanged(int visibility) {
        if (preventBackgroundThrottle && visibility != View.VISIBLE) {
            super.onWindowVisibilityChanged(View.VISIBLE);
        } else {
            super.onWindowVisibilityChanged(visibility);
        }
    }
}
