package li.home.kw5.yutooob;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import android.view.View;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.ProgressBar;
import android.widget.TextView;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.TimeUnit;

public class MainActivity extends Activity {
    private static final String TAG = "Yutooob";
    private static final String DB_DRIVER = "bun-sqlite";
    private static final int HEALTH_TIMEOUT_MS = 60_000;

    private View startup;
    private WebView webView;
    private ProgressBar progress;
    private TextView status;
    private Button retryButton;
    private volatile Process backendProcess;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        startup = findViewById(R.id.startup);
        webView = findViewById(R.id.webView);
        progress = findViewById(R.id.progress);
        status = findViewById(R.id.status);
        retryButton = findViewById(R.id.retryButton);

        configureWebView();
        retryButton.setOnClickListener(v -> startLocalMode());
        startLocalMode();
    }

    @Override
    protected void onDestroy() {
        if (isFinishing()) stopBackend();
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (webView.getVisibility() == View.VISIBLE && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme();
                if ("http".equals(scheme) || "https".equals(scheme)) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception e) {
                    Log.w(TAG, "No activity for " + uri, e);
                }
                return true;
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                request.deny();
            }

            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                Log.i(TAG + "Web", message.message() + " @" + message.sourceId() + ":" + message.lineNumber());
                return super.onConsoleMessage(message);
            }
        });
    }

    private void showStarting() {
        startup.setVisibility(View.VISIBLE);
        webView.setVisibility(View.GONE);
        progress.setVisibility(View.VISIBLE);
        status.setVisibility(View.VISIBLE);
        status.setText(R.string.starting_local);
        status.setTextColor(Color.parseColor("#555555"));
        retryButton.setVisibility(View.GONE);
    }

    private void showError(String message) {
        startup.setVisibility(View.VISIBLE);
        webView.setVisibility(View.GONE);
        progress.setVisibility(View.GONE);
        status.setVisibility(View.VISIBLE);
        status.setText(message);
        status.setTextColor(Color.parseColor("#b00020"));
        retryButton.setVisibility(View.VISIBLE);
    }

    private void showWebView() {
        startup.setVisibility(View.GONE);
        webView.setVisibility(View.VISIBLE);
    }

    private void startLocalMode() {
        stopBackend();
        showStarting();

        Thread thread = new Thread(() -> {
            Process process = null;
            try {
                File runtimeDir = new File(getFilesDir(), "runtime");
                File dataDir = new File(getFilesDir(), "data");
                if (!dataDir.isDirectory() && !dataDir.mkdirs()) {
                    throw new IOException("Could not create app data directory");
                }
                ensureRuntime(runtimeDir);

                File bun = new File(getApplicationInfo().nativeLibraryDir, "libbun.so");
                if (!bun.isFile()) {
                    throw new IOException("Bundled Bun runtime is missing from the APK");
                }
                File backendDir = new File(runtimeDir, "backend");
                File entry = new File(backendDir, "dist/server/index.js");
                if (!entry.isFile()) {
                    throw new IOException("Bundled backend is missing from the APK");
                }

                int port = findFreePort();
                File logFile = new File(dataDir, "backend.log");
                ProcessBuilder builder = new ProcessBuilder(
                        bun.getAbsolutePath(),
                        "--max-http-header-size=65536",
                        entry.getAbsolutePath());
                builder.directory(backendDir);
                builder.redirectErrorStream(true);
                builder.redirectOutput(ProcessBuilder.Redirect.appendTo(logFile));

                Map<String, String> env = builder.environment();
                env.put("NODE_ENV", "production");
                env.put("YUTOOOB_LOCAL", "true");
                env.put("YUTOOOB_DB_DRIVER", DB_DRIVER);
                env.put("HOST", "127.0.0.1");
                env.put("PORT", String.valueOf(port));
                env.put("DATABASE_PATH", new File(dataDir, "yutooob.db").getAbsolutePath());
                env.put("FRONTEND_DIR", new File(runtimeDir, "frontend").getAbsolutePath());
                env.put("RUN_MIGRATIONS", "true");
                env.put("LOG_LEVEL", "info");
                env.put("HOME", runtimeDir.getAbsolutePath());
                env.put("TMPDIR", getCacheDir().getAbsolutePath());

                process = builder.start();
                backendProcess = process;
                if (isFinishing() || isDestroyed()) {
                    killProcess(process);
                    return;
                }

                if (!waitForBackend(port, process)) {
                    throw new IOException("Local backend did not become ready" + logTail(logFile));
                }

                final Process started = process;
                final int chosenPort = port;
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()) {
                        killProcess(started);
                        return;
                    }
                    backendProcess = started;
                    showWebView();
                    webView.loadUrl("http://127.0.0.1:" + chosenPort + "/");
                });
            } catch (Exception e) {
                Log.e(TAG, "Failed to start local backend", e);
                final String message = e.getMessage() == null ? e.toString() : e.getMessage();
                if (process != null) killProcess(process);
                if (backendProcess == process) backendProcess = null;
                runOnUiThread(() -> {
                    if (!isFinishing() && !isDestroyed()) {
                        showError("Couldn't start the local backend.\n\n" + message);
                    }
                });
            }
        }, "yutooob-local-backend");
        thread.setDaemon(true);
        thread.start();
    }

    private void stopBackend() {
        Process process = backendProcess;
        backendProcess = null;
        if (process != null) killProcess(process);
    }

    private void killProcess(Process process) {
        process.destroy();
        try {
            if (!process.waitFor(2, TimeUnit.SECONDS)) process.destroyForcibly();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            process.destroyForcibly();
        }
    }

    private boolean waitForBackend(int port, Process process) {
        long deadline = SystemClock.uptimeMillis() + HEALTH_TIMEOUT_MS;
        while (SystemClock.uptimeMillis() < deadline) {
            if (!process.isAlive()) return false;
            HttpURLConnection connection = null;
            try {
                URL url = new URL("http://127.0.0.1:" + port + "/api/health");
                connection = (HttpURLConnection) url.openConnection();
                connection.setConnectTimeout(500);
                connection.setReadTimeout(500);
                if (connection.getResponseCode() == 200) return true;
            } catch (IOException ignored) {
                // The server is probably still starting.
            } finally {
                if (connection != null) connection.disconnect();
            }
            try {
                Thread.sleep(200);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return false;
            }
        }
        return false;
    }

    private int findFreePort() throws IOException {
        try (ServerSocket socket = new ServerSocket(0, 0, InetAddress.getByName("127.0.0.1"))) {
            return socket.getLocalPort();
        }
    }

    private void ensureRuntime(File runtimeDir) throws IOException {
        String version = runtimeVersion();
        File marker = new File(runtimeDir, "version");
        boolean current = marker.isFile()
                && new File(runtimeDir, "backend/dist/server/index.js").isFile()
                && new File(runtimeDir, "frontend/index.html").isFile()
                && version.equals(readFile(marker));
        if (current) return;

        deleteRecursively(runtimeDir);
        if (!runtimeDir.mkdirs()) throw new IOException("Could not create runtime directory");
        copyAssetDir(getAssets(), "runtime", runtimeDir);
        try (FileOutputStream out = new FileOutputStream(marker)) {
            out.write(version.getBytes(StandardCharsets.UTF_8));
        }
    }

    private String runtimeVersion() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            return info.getLongVersionCode() + ":" + info.versionName;
        } catch (Exception e) {
            return "unknown";
        }
    }

    private void copyAssetDir(AssetManager assets, String path, File destination) throws IOException {
        String[] children = assets.list(path);
        if (children == null || children.length == 0) {
            File parent = destination.getParentFile();
            if (parent != null && !parent.isDirectory() && !parent.mkdirs()) {
                throw new IOException("Could not create " + parent);
            }
            try (InputStream in = assets.open(path);
                 OutputStream out = new FileOutputStream(destination)) {
                byte[] buffer = new byte[65536];
                int count;
                while ((count = in.read(buffer)) != -1) out.write(buffer, 0, count);
            }
            return;
        }
        if (!destination.isDirectory() && !destination.mkdirs()) {
            throw new IOException("Could not create " + destination);
        }
        for (String child : children) {
            copyAssetDir(assets, path + "/" + child, new File(destination, child));
        }
    }

    private static void deleteRecursively(File file) {
        if (!file.exists()) return;
        File[] children = file.listFiles();
        if (children != null) {
            for (File child : children) deleteRecursively(child);
        }
        //noinspection ResultOfMethodCallIgnored
        file.delete();
    }

    private static String readFile(File file) {
        try (InputStream in = new FileInputStream(file)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            int count;
            while ((count = in.read(buffer)) != -1) out.write(buffer, 0, count);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            return "";
        }
    }

    private static String logTail(File file) {
        String contents = readFile(file);
        int max = 4000;
        if (contents.length() <= max) return "\n\n" + contents;
        return "\n\n…" + contents.substring(contents.length() - max);
    }
}
