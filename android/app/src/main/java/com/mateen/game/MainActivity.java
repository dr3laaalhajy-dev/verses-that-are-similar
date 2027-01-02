package com.mateen.game;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.database.DataSnapshot;
import com.google.firebase.database.DatabaseError;
import com.google.firebase.database.DatabaseReference;
import com.google.firebase.database.FirebaseDatabase;
import com.google.firebase.database.ValueEventListener;
import com.google.firebase.messaging.FirebaseMessaging;
import com.mateen.game.controllers.AppUpdateManager;
import com.mateen.game.models.AppVersionControl;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

public class MainActivity extends BridgeActivity {

    private static final String TAG = "MainActivity";
    private static final int NOTIFICATION_PERMISSION_REQUEST_CODE = 1002;
    private static final String VERSION_CONTROL_API_URL = "https://mateen-quran.vercel.app/api/version-control";
    private static final long UPDATE_POLL_INTERVAL_MS = 30000; // 30 seconds real-time poll

    private static MainActivity activeInstance;

    /** المكان الذي يفتحه الإشعار المضغوط، حتى تأخذه صفحة الويب حين تجهز */
    private volatile String notificationRoute;

    private ValueEventListener updateListener;
    private DatabaseReference versionRef;

    private final Handler updatePollHandler = new Handler(Looper.getMainLooper());
    private final Runnable updatePollRunnable = new Runnable() {
        @Override
        public void run() {
            checkUpdatesFromApi();
            updatePollHandler.postDelayed(this, UPDATE_POLL_INTERVAL_MS);
        }
    };

    public static void broadcastTokenToWeb(String token) {
        if (activeInstance != null && token != null && !token.trim().isEmpty()) {
            activeInstance.sendNativeFcmTokenToWeb(token);
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        activeInstance = this;
        MyFirebaseMessagingService.ensureNotificationChannel(this);

        // تهيئة الفايربيس مسبقاً لضمان عمل الـ FCM
        ensureFirebaseInitialized(this);

        // تهيئة الـ WebView الشاملة (DOM Storage، النوافذ المتعددة، الجسر البرمجي، الروابط الخارجية)
        setupWebView();

        // زر الرجوع: طبقة واحدة في كل ضغطة، مثل الويب
        setupBackButton();

        // فتح التطبيق بالضغط على إشعار وهو مغلق
        if (savedInstanceState == null) keepNotificationRoute(getIntent());

        // الاستماع الحصري لعميل الأندرويد (Java Client Only)
        listenForAndroidAppUpdates();
    }

    /** الضغط على إشعار والتطبيق في الخلفية */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (keepNotificationRoute(intent)) {
            runInPage("window.dispatchEvent(new Event('androidNotificationOpened'));", null);
        }
    }

    /**
     * يحفظ مكان الإشعار. فتح التطبيق من قائمة التطبيقات الأخيرة يعيد الـ Intent القديم، فلا يُحسب.
     */
    private boolean keepNotificationRoute(Intent intent) {
        if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return false;
        for (String key : new String[]{"route", "target_url", "relative_url"}) {
            String route = intent.getStringExtra(key);
            if (route != null && !route.trim().isEmpty()) {
                notificationRoute = route.trim();
                return true;
            }
        }
        return false;
    }

    private void runInPage(String script, android.webkit.ValueCallback<String> answer) {
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().evaluateJavascript(script, answer);
        }
    }

    /**
     * زر الرجوع مثل الويب: الطبقات تحسبها الصفحة في history.state.layer (src/lib/backLayers.ts).
     * في الرئيسية وحدها (0) يخرج من التطبيق.
     */
    private void setupBackButton() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() == null || getBridge().getWebView() == null) {
                    moveTaskToBack(true);
                    return;
                }
                runInPage("(function(){if(history.state&&history.state.layer>0){history.back();return 1}return 0})()", answer -> {
                    if (!"1".equals(answer)) moveTaskToBack(true);
                });
            }
        });
    }

    @Override
    public void onResume() {
        super.onResume();

        // التأكد من توفر إعدادات الـ WebView والجسر البرمجي
        setupWebView();

        // فحص التحديثات فور عودة المستخدم للتطبيق
        listenForAndroidAppUpdates();

        // بدء الفحص الدوري اللحظي لمزامنة إلغاء التنبيه (isUpdateActive=false)
        updatePollHandler.removeCallbacks(updatePollRunnable);
        updatePollHandler.postDelayed(updatePollRunnable, UPDATE_POLL_INTERVAL_MS);
    }

    @Override
    public void onPause() {
        super.onPause();
        updatePollHandler.removeCallbacks(updatePollRunnable);
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        if (activeInstance == this) {
            activeInstance = null;
        }
        updatePollHandler.removeCallbacks(updatePollRunnable);
        try {
            if (versionRef != null && updateListener != null) {
                versionRef.removeEventListener(updateListener);
            }
        } catch (Exception e) {
            Log.w(TAG, "Error removing updateListener: " + e.getMessage());
        }
    }

    /**
     * فحص توفر Firebase لتفادي أي انهيار في حال عدم وجود google-services.json
     */
    private boolean isFirebaseAvailable() {
        try {
            if (FirebaseApp.getApps(this).isEmpty()) {
                FirebaseApp.initializeApp(this);
            }
            return !FirebaseApp.getApps(this).isEmpty();
        } catch (Exception e) {
            Log.w(TAG, "FirebaseApp could not be initialized (google-services.json may be missing): " + e.getMessage());
            return false;
        }
    }

    /**
     * فحص التحديثات عبر API الخادم المباشر (Vercel Backend /api/version-control)
     * يضمن عمل نظام التحديثات لعميل الأندرويد بشكل موثوق وسريع
     */
    private void checkUpdatesFromApi() {
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(VERSION_CONTROL_API_URL);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(8000);
                conn.setRequestProperty("Accept", "application/json");

                int responseCode = conn.getResponseCode();
                if (responseCode == 200) {
                    BufferedReader reader = new BufferedReader(new InputStreamReader(conn.getInputStream()));
                    StringBuilder sb = new StringBuilder();
                    String line;
                    while ((line = reader.readLine()) != null) {
                        sb.append(line);
                    }
                    reader.close();

                    JSONObject json = new JSONObject(sb.toString());

                    // 1. الشرط الاستباقي: فحص حالة التفعيل isUpdateActive
                    boolean isUpdateActive = json.optBoolean("isUpdateActive", true);
                    if (!isUpdateActive) {
                        Log.i(TAG, "API Update check: isUpdateActive=false. Dismissing dialog if visible.");
                        runOnUiThread(() -> AppUpdateManager.dismissActiveDialog(false));
                        return;
                    }

                    // 2. قراءة latestAndroidVersionCode ومقارنتها مع BuildConfig.VERSION_CODE
                    long latestAndroidVersionCode = json.optLong("latestAndroidVersionCode", 
                            json.optLong("latestVersionCode", 0));
                    long installedVersionCode = BuildConfig.VERSION_CODE;

                    Log.d(TAG, "API Version Check: latest=" + latestAndroidVersionCode 
                            + ", installed=" + installedVersionCode);

                    if (latestAndroidVersionCode > installedVersionCode) {
                        AppVersionControl updateInfo = new AppVersionControl();
                        updateInfo.setLatestAndroidVersionCode((int) latestAndroidVersionCode);
                        updateInfo.setLatestVersionCode((int) latestAndroidVersionCode);
                        updateInfo.setUpdateNotes(json.optString("updateNotes", ""));
                        updateInfo.setForceUpdate(json.optBoolean("isForceUpdate", false));
                        updateInfo.setUpdateActive(isUpdateActive);
                        updateInfo.setPlayStoreLink(json.optString("playStoreLink", ""));
                        updateInfo.setApkLink(json.optString("apkLink", ""));

                        runOnUiThread(() -> {
                            if (!isFinishing() && !isDestroyed()) {
                                AppUpdateManager.showUpdateBottomSheetDialog(MainActivity.this, updateInfo);
                            }
                        });
                    }
                }
            } catch (Exception e) {
                Log.w(TAG, "Failed to check updates from API: " + e.getMessage());
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        }).start();
    }

    /**
     * استماع حصري لتطبيق الأندرويد:
     * 1. يستدعي API الخادم المباشر عبر HTTP.
     * 2. يستمع لقناة Firebase Realtime Database كقناة فورية إضافية إن كانت مهيأة.
     */
    private void listenForAndroidAppUpdates() {
        // فحص فوري عبر الخادم
        checkUpdatesFromApi();

        try {
            if (!isFirebaseAvailable()) {
                Log.d(TAG, "Firebase Realtime Database is not active. Using API polling channel.");
                return;
            }

            if (versionRef == null) {
                versionRef = FirebaseDatabase.getInstance()
                        .getReference("app_settings")
                        .child("version_control");
            }

            if (updateListener != null) {
                versionRef.removeEventListener(updateListener);
            }

            updateListener = new ValueEventListener() {
                @Override
                public void onDataChange(@NonNull DataSnapshot snapshot) {
                    if (isFinishing() || isDestroyed() || !snapshot.exists()) return;

                    // 1. الشرط الاستباقي في السطر الأول: فحص isUpdateActive
                    boolean isUpdateActive = true;
                    if (snapshot.hasChild("isUpdateActive")) {
                        Boolean activeVal = snapshot.child("isUpdateActive").getValue(Boolean.class);
                        if (activeVal != null) {
                            isUpdateActive = activeVal;
                        }
                    }

                    // التفاعل اللحظي (Real-time Dismiss): إذا أصبحت false، يتم استدعاء dialog.dismiss() فوراً
                    if (!isUpdateActive) {
                        Log.i(TAG, "Update alert disabled in Firebase (isUpdateActive=false). Dismissing dialog.");
                        AppUpdateManager.dismissActiveDialog(false);
                        return;
                    }

                    AppVersionControl updateInfo = snapshot.getValue(AppVersionControl.class);
                    if (updateInfo == null) return;

                    long latestAndroidVersionCode = 0;
                    if (snapshot.hasChild("latestAndroidVersionCode")) {
                        Object val = snapshot.child("latestAndroidVersionCode").getValue();
                        if (val instanceof Number) {
                            latestAndroidVersionCode = ((Number) val).longValue();
                        }
                    } else {
                        latestAndroidVersionCode = updateInfo.getLatestAndroidVersionCode();
                    }

                    long installedVersionCode = BuildConfig.VERSION_CODE;

                    Log.d(TAG, "Firebase Version Check: latestAndroidVersionCode=" 
                            + latestAndroidVersionCode + ", BuildConfig.VERSION_CODE=" + installedVersionCode);

                    if (latestAndroidVersionCode > installedVersionCode) {
                        AppUpdateManager.showUpdateBottomSheetDialog(MainActivity.this, updateInfo);
                    }
                }

                @Override
                public void onCancelled(@NonNull DatabaseError error) {
                    Log.e(TAG, "Failed to read Firebase version control: " + error.getMessage());
                }
            };

            versionRef.addValueEventListener(updateListener);
        } catch (Exception e) {
            Log.e(TAG, "Failed to initialize Firebase version listener: " + e.getMessage());
        }
    }

    /**
     * إعداد وتهيئة الـ WebView: تفعيل DOM Storage، الجسر البرمجي، والنوافذ المتعددة والروابط الخارجية
     */
    private void setupWebView() {
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                WebView webView = getBridge().getWebView();

                // 1. تفعيل التخزين المحلي (DOM Storage) وقواعد البيانات
                WebSettings settings = webView.getSettings();
                settings.setJavaScriptEnabled(true);
                settings.setDomStorageEnabled(true);
                settings.setDatabaseEnabled(true);

                // 2. تفعيل دعم النوافذ المتعددة والروابط المنبثقة (target="_blank")
                settings.setSupportMultipleWindows(true);
                settings.setJavaScriptCanOpenWindowsAutomatically(true);

                // 3. ربط الجسر البرمجي AndroidBridge
                webView.addJavascriptInterface(new AndroidBridge(this), "AndroidBridge");

                // 4. تعيين Custom Clients لمعالجة الروابط الخارجية والنوافذ المنبثقة
                webView.setWebViewClient(new CustomWebViewClient(getBridge()));
                webView.setWebChromeClient(new CustomWebChromeClient(getBridge()));

                Log.i(TAG, "WebView configured with DOM storage, multiple windows, and custom clients");
            }
        } catch (Exception e) {
            Log.e(TAG, "Failed to setup WebView: " + e.getMessage(), e);
        }
    }

    /**
     * فحص ما إذا كان الرابط خارجياً (مثل سياسة الخصوصية، شبكات التواصل، أو أي رابط خارج نطاق التطبيق)
     */
    private boolean isExternalUri(Uri uri) {
        if (uri == null) return false;
        String scheme = uri.getScheme();
        if (scheme == null) return false;

        if (scheme.equalsIgnoreCase("mailto") ||
            scheme.equalsIgnoreCase("tel") ||
            scheme.equalsIgnoreCase("sms") ||
            scheme.equalsIgnoreCase("whatsapp") ||
            scheme.equalsIgnoreCase("market")) {
            return true;
        }

        if (scheme.equalsIgnoreCase("http") || scheme.equalsIgnoreCase("https")) {
            String host = uri.getHost();
            if (host == null) return false;

            if (host.equalsIgnoreCase("localhost") || host.equalsIgnoreCase("127.0.0.1")) {
                String path = uri.getPath();
                if (path != null && (path.endsWith("privacy.html") || path.contains("privacy") || path.contains("terms"))) {
                    return true;
                }
                return false;
            }
            return true;
        }

        return false;
    }

    /**
     * فتح الرابط الخارجي عبر متصفح النظام الأساسي
     */
    public void openInSystemBrowser(Uri uri) {
        if (uri == null) return;
        try {
            String urlStr = uri.toString();
            if (uri.getHost() != null && (uri.getHost().equalsIgnoreCase("localhost") || uri.getHost().equalsIgnoreCase("127.0.0.1"))) {
                String path = uri.getPath();
                if (path != null && !path.startsWith("/")) path = "/" + path;
                urlStr = "https://mateen-quran.vercel.app" + (path != null ? path : "");
            }

            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(urlStr));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
            Log.i(TAG, "Opened external url in system browser: " + urlStr);
        } catch (Exception e) {
            Log.w(TAG, "Failed to open external url in browser: " + e.getMessage());
        }
    }

    /**
     * عميل الـ WebView المخصص لمعالجة الروابط الخارجية وفتحها في متصفح النظام
     */
    public class CustomWebViewClient extends BridgeWebViewClient {

        public CustomWebViewClient(Bridge bridge) {
            super(bridge);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (request != null && request.getUrl() != null) {
                Uri uri = request.getUrl();
                if (isExternalUri(uri)) {
                    openInSystemBrowser(uri);
                    return true;
                }
            }
            return super.shouldOverrideUrlLoading(view, request);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            if (url != null) {
                Uri uri = Uri.parse(url);
                if (isExternalUri(uri)) {
                    openInSystemBrowser(uri);
                    return true;
                }
            }
            return super.shouldOverrideUrlLoading(view, url);
        }
    }

    /**
     * عميل WebChromeClient المخصص لدعم target="_blank" ومعالجة رسائل التنبيه والتأكيد
     */
    public class CustomWebChromeClient extends BridgeWebChromeClient {

        public CustomWebChromeClient(Bridge bridge) {
            super(bridge);
        }

        @Override
        public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
            WebView tempWebView = new WebView(view.getContext());
            tempWebView.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    if (request != null && request.getUrl() != null) {
                        openInSystemBrowser(request.getUrl());
                    }
                    return true;
                }

                @Override
                public boolean shouldOverrideUrlLoading(WebView view, String url) {
                    if (url != null) {
                        openInSystemBrowser(Uri.parse(url));
                    }
                    return true;
                }
            });

            WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
            transport.setWebView(tempWebView);
            resultMsg.sendToTarget();
            return true;
        }

        @Override
        public boolean onJsAlert(WebView view, String url, String message, final JsResult result) {
            if (isFinishing() || isDestroyed()) {
                result.cancel();
                return true;
            }
            new AlertDialog.Builder(view.getContext())
                    .setTitle(R.string.app_name)
                    .setMessage(message)
                    .setPositiveButton(android.R.string.ok, (dialog, which) -> {
                        dialog.dismiss();
                        result.confirm();
                    })
                    .setOnCancelListener(dialog -> {
                        dialog.dismiss();
                        result.cancel();
                    })
                    .setCancelable(false)
                    .show();
            return true;
        }

        @Override
        public boolean onJsConfirm(WebView view, String url, String message, final JsResult result) {
            if (isFinishing() || isDestroyed()) {
                result.cancel();
                return true;
            }
            new AlertDialog.Builder(view.getContext())
                    .setTitle(R.string.app_name)
                    .setMessage(message)
                    .setPositiveButton(android.R.string.ok, (dialog, which) -> {
                        dialog.dismiss();
                        result.confirm();
                    })
                    .setNegativeButton(android.R.string.cancel, (dialog, which) -> {
                        dialog.dismiss();
                        result.cancel();
                    })
                    .setOnCancelListener(dialog -> {
                        dialog.dismiss();
                        result.cancel();
                    })
                    .setCancelable(false)
                    .show();
            return true;
        }
    }

    /**
     * ضمان تهيئة الفايربيس برمجياً إن لم تكن مهيأة بعد
     */
    public static void ensureFirebaseInitialized(Context context) {
        try {
            if (FirebaseApp.getApps(context).isEmpty()) {
                FirebaseOptions options = new FirebaseOptions.Builder()
                        .setApplicationId("1:454602577030:android:551f014003683a63e92d07")
                        .setApiKey("AIzaSyAux6Fg_GonGCh0OBoyGG7GAFNjXBc8NEk")
                        .setProjectId("mateen-229f8")
                        .setGcmSenderId("454602577030")
                        .setStorageBucket("mateen-229f8.firebasestorage.app")
                        .setDatabaseUrl("https://mateen-229f8-default-rtdb.firebaseio.com")
                        .build();
                FirebaseApp.initializeApp(context, options);
                Log.i(TAG, "Firebase initialized programmatically");
            }
        } catch (Exception e) {
            Log.e(TAG, "Failed to initialize Firebase programmatically: " + e.getMessage(), e);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == NOTIFICATION_PERMISSION_REQUEST_CODE) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            Log.i(TAG, "onRequestPermissionsResult for POST_NOTIFICATIONS: " + granted);
            notifyWebPermissionResult(granted);
            if (granted) {
                fetchAndSendNativeFcmToken();
            }
        }
    }

    /**
     * إشعار صفحة الويب بنتيجة منح الصلاحية عبر Event مخصص في Javascript
     */
    private void notifyWebPermissionResult(boolean granted) {
        runOnUiThread(() -> {
            try {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    String script = "window.dispatchEvent(new CustomEvent('androidNotificationPermissionResult', { detail: { granted: " + granted + " } }));";
                    getBridge().getWebView().evaluateJavascript(script, null);
                }
            } catch (Exception e) {
                Log.w(TAG, "Error notifying WebView of permission result: " + e.getMessage());
            }
        });
    }

    /**
     * جلب الـ Native FCM Token وإرساله للويب
     */
    public void fetchAndSendNativeFcmToken() {
        try {
            ensureFirebaseInitialized(this);

            // فحص التوكن المحفوظ محلياً أولاً
            String cachedToken = getSharedPreferences("mateen_fcm_prefs", Context.MODE_PRIVATE)
                    .getString("native_fcm_token", null);
            if (cachedToken != null && !cachedToken.trim().isEmpty()) {
                Log.i(TAG, "Dispatched cached native FCM token to web");
                sendNativeFcmTokenToWeb(cachedToken);
            }

            // طلب التوكن من FirebaseMessaging Native مباشرة
            FirebaseMessaging.getInstance().getToken()
                    .addOnCompleteListener(task -> {
                        if (!task.isSuccessful()) {
                            Log.w(TAG, "Fetching Native FCM registration token failed: ", task.getException());
                            return;
                        }
                        String token = task.getResult();
                        if (token != null && !token.trim().isEmpty()) {
                            Log.i(TAG, "Fetched new Native FCM Token: " + token);
                            getSharedPreferences("mateen_fcm_prefs", Context.MODE_PRIVATE)
                                    .edit()
                                    .putString("native_fcm_token", token)
                                    .apply();
                            sendNativeFcmTokenToWeb(token);
                        }
                    });
        } catch (Exception e) {
            Log.e(TAG, "Error in fetchAndSendNativeFcmToken: " + e.getMessage(), e);
        }
    }

    /**
     * إرسال التوكن الأصلي للـ WebView عبر Event مخصص
     */
    public void sendNativeFcmTokenToWeb(String token) {
        if (token == null || token.trim().isEmpty()) return;
        runOnUiThread(() -> {
            try {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    String script = "window.dispatchEvent(new CustomEvent('androidFcmTokenReceived', { detail: { token: '" + token.trim() + "' } }));";
                    getBridge().getWebView().evaluateJavascript(script, null);
                    Log.i(TAG, "Native FCM token sent to WebView via androidFcmTokenReceived");
                }
            } catch (Exception e) {
                Log.w(TAG, "Error sending native token to WebView: " + e.getMessage());
            }
        });
    }

    /**
     * كائن الجسر البرمجي المتاح لـ Javascript عبر window.AndroidBridge
     */
    public class AndroidBridge {
        /** مكان الإشعار المضغوط، مرة واحدة. فارغ إن لم يوجد */
        @JavascriptInterface
        public String takeNotificationRoute() {
            String route = notificationRoute;
            notificationRoute = null;
            return route == null ? "" : route;
        }

        /** نافذة المشاركة في النظام: نص، ومعه صورة PNG إن وُجدت */
        @JavascriptInterface
        public boolean share(String text, String imageBase64, String fileName) {
            try {
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType("text/plain");
                if (text != null && !text.isEmpty()) send.putExtra(Intent.EXTRA_TEXT, text);
                if (imageBase64 != null && !imageBase64.isEmpty()) {
                    File folder = new File(getCacheDir(), "shared");
                    if (!folder.exists() && !folder.mkdirs()) return false;
                    File file = new File(folder, safeImageName(fileName));
                    try (OutputStream out = new FileOutputStream(file)) {
                        out.write(Base64.decode(imageBase64, Base64.DEFAULT));
                    }
                    Uri uri = FileProvider.getUriForFile(activity, getPackageName() + ".fileprovider", file);
                    send.setType("image/png");
                    send.putExtra(Intent.EXTRA_STREAM, uri);
                    send.setClipData(ClipData.newRawUri("", uri));
                    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                }
                activity.runOnUiThread(() -> startActivity(Intent.createChooser(send, null)));
                return true;
            } catch (Exception e) {
                Log.w(TAG, "Share failed: " + e.getMessage());
                return false;
            }
        }

        /** حفظ صورة PNG في معرض الصور. false في أندرويد 9 وما قبله: تستعمل الصفحة نافذة المشاركة */
        @JavascriptInterface
        public boolean saveImage(String imageBase64, String fileName) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || imageBase64 == null || imageBase64.isEmpty()) return false;
            ContentResolver resolver = getContentResolver();
            Uri uri = null;
            try {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Images.Media.DISPLAY_NAME, safeImageName(fileName));
                values.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
                values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Mateen");
                values.put(MediaStore.Images.Media.IS_PENDING, 1);
                uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                if (uri == null) return false;
                try (OutputStream out = resolver.openOutputStream(uri)) {
                    if (out == null) throw new IOException("no stream");
                    out.write(Base64.decode(imageBase64, Base64.DEFAULT));
                }
                values.clear();
                values.put(MediaStore.Images.Media.IS_PENDING, 0);
                resolver.update(uri, values, null, null);
                return true;
            } catch (Exception e) {
                Log.w(TAG, "Saving the image failed: " + e.getMessage());
                if (uri != null) resolver.delete(uri, null, null);
                return false;
            }
        }

        private String safeImageName(String fileName) {
            String name = fileName == null ? "" : fileName.replaceAll("[^\\p{L}\\p{N}_-]+", "_").replaceAll("_png$", "");
            return (name.isEmpty() ? "mateen" : name.substring(0, Math.min(60, name.length()))) + ".png";
        }

        private final Activity activity;

        public AndroidBridge(Activity activity) {
            this.activity = activity;
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            Log.i(TAG, "AndroidBridge.requestNotificationPermission invoked from JavaScript");
            activity.runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    if (ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS)
                            != PackageManager.PERMISSION_GRANTED) {
                        ActivityCompat.requestPermissions(
                                activity,
                                new String[]{Manifest.permission.POST_NOTIFICATIONS},
                                NOTIFICATION_PERMISSION_REQUEST_CODE
                        );
                    } else {
                        Log.i(TAG, "POST_NOTIFICATIONS permission already granted");
                        notifyWebPermissionResult(true);
                        fetchAndSendNativeFcmToken();
                    }
                } else {
                    boolean enabled = NotificationManagerCompat.from(activity).areNotificationsEnabled();
                    Log.i(TAG, "Android < 13 notifications enabled: " + enabled);
                    notifyWebPermissionResult(enabled);
                    if (enabled) {
                        fetchAndSendNativeFcmToken();
                    }
                }
            });
        }

        @JavascriptInterface
        public void getFcmToken() {
            Log.i(TAG, "AndroidBridge.getFcmToken invoked from JavaScript");
            activity.runOnUiThread(() -> fetchAndSendNativeFcmToken());
        }

        @JavascriptInterface
        public boolean isNotificationPermissionGranted() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                return ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS)
                        == PackageManager.PERMISSION_GRANTED;
            }
            return NotificationManagerCompat.from(activity).areNotificationsEnabled();
        }
    }
}
