package local.pepapico.agenthub.mobile;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.OutputStream;
import java.io.InputStreamReader;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.HttpURLConnection;
import java.net.NetworkInterface;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorCompletionService;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

public class MainActivity extends Activity {
    private static final String PREFS = "agenthub_mobile";
    private static final String PREF_SERVER_URL = "server_url";
    private static final String PREF_ACCOUNT = "account";
    private static final String PREF_DISPLAY_NAME = "display_name";
    private static final String PREF_OFFLINE_HOME = "offline_home";
    private static final String PREF_OFFLINE_SYNCED_AT = "offline_synced_at";
    private static final String DEFAULT_SYNC_SERVER_URL = BuildConfig.AGENTHUB_SYNC_URL;
    private static final String TEST_ACCOUNT_CODE = "000";

    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private SharedPreferences prefs;
    private LinearLayout root;
    private EditText accountInput;
    private TextView statusText;
    private TextView profileName;
    private TextView profileMeta;
    private LinearLayout conversationList;
    private WebView webView;
    private JSONObject lastHomeState;
    private String currentScreen = "login";
    private String currentHomeTab = "messages";
    private String currentConversationId = "";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        configureSystemBars();
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        if (prefs.getString(PREF_ACCOUNT, "").trim().isEmpty()) {
            showLoginScreen();
        } else {
            JSONObject offlineHome = loadOfflineHomeState();
            if (offlineHome != null) {
                lastHomeState = offlineHome;
                showHomeScreen(offlineHome);
            } else {
                showHomeScreen(null);
                syncHome(false);
            }
        }
    }

    private void showLoginScreen() {
        currentScreen = "login";
        webView = null;
        root = baseRoot();

        LinearLayout card = vertical();
        card.setPadding(dp(22), dp(24), dp(22), dp(22));
        card.setBackground(rounded(Color.WHITE, 18, 0));
        LinearLayout.LayoutParams cardParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        cardParams.setMargins(dp(16), dp(22), dp(16), dp(12));
        root.addView(card, cardParams);

        TextView logo = label("AH", 20, Color.WHITE, true);
        logo.setGravity(Gravity.CENTER);
        logo.setBackground(rounded(Color.rgb(7, 193, 96), 14, 0));
        LinearLayout.LayoutParams logoParams = new LinearLayout.LayoutParams(dp(56), dp(56));
        card.addView(logo, logoParams);

        TextView title = label("登录 AgentHub", 25, Color.rgb(25, 25, 25), true);
        title.setPadding(0, dp(18), 0, dp(4));
        card.addView(title);

        TextView subtitle = label("输入账号后自动同步电脑端联系人、会话和审批信息。", 14, Color.rgb(96, 96, 96), false);
        subtitle.setPadding(0, 0, 0, dp(18));
        card.addView(subtitle);

        accountInput = input("账号 / 邮箱 / 昵称");
        accountInput.setText(prefs.getString(PREF_ACCOUNT, ""));
        card.addView(accountInput, fullWidth(dp(48), 0, 0, 0, dp(12)));

        Button loginButton = primaryButton("同步并进入");
        loginButton.setOnClickListener(view -> loginAndSync());
        card.addView(loginButton, fullWidth(dp(48), 0, 0, 0, dp(10)));

        Button helpButton = secondaryButton("使用说明");
        helpButton.setOnClickListener(view -> showHelpDialog());
        card.addView(helpButton, fullWidth(dp(46), 0, 0, 0, dp(10)));

        Button importButton = secondaryButton("Import Sync Code");
        importButton.setOnClickListener(view -> showImportSyncCodeDialog());
        card.addView(importButton, fullWidth(dp(46), 0, 0, 0, 0));

        statusText = label("同步服务已内置配置。联网后登录即可同步，不需要填写服务器地址。", 13, Color.rgb(96, 96, 96), false);
        statusText.setPadding(dp(18), dp(8), dp(18), 0);
        root.addView(statusText);

        addLoginGuide();
        setContentView(root);
    }

    private void addLoginGuide() {
        LinearLayout guide = vertical();
        guide.setPadding(dp(18), dp(16), dp(18), dp(16));
        guide.setBackground(rounded(Color.WHITE, 14, 0));
        root.addView(guide, fullWidth(ViewGroup.LayoutParams.WRAP_CONTENT, dp(16), dp(8), dp(16), 0));

        guide.addView(label("怎么使用", 16, Color.rgb(25, 25, 25), true));
        guide.addView(label("1. 打开 App，输入电脑端同一账号。", 13, Color.rgb(80, 80, 80), false));
        guide.addView(label("2. 点击“同步并进入”，App 会从云端同步会话和 Agent。", 13, Color.rgb(80, 80, 80), false));
        guide.addView(label("3. 首页像微信一样显示多条 Agent 会话，右上角 + 可新建聊天。", 13, Color.rgb(80, 80, 80), false));
    }

    private void showImportSyncCodeDialog() {
        LinearLayout container = vertical();
        container.setPadding(dp(4), 0, dp(4), 0);

        TextView message = label("Copy the offline sync code from the desktop app, then paste it here.", 14, Color.rgb(80, 80, 80), false);
        message.setPadding(0, 0, 0, dp(10));
        container.addView(message);

        EditText input = new EditText(this);
        input.setMinLines(6);
        input.setMaxLines(6);
        input.setHint("Paste AGENTHUB_SYNC_V1 code");
        input.setSingleLine(false);
        input.setGravity(Gravity.TOP | Gravity.START);
        input.setHorizontalScrollBarEnabled(false);
        input.setVerticalScrollBarEnabled(true);
        input.setOverScrollMode(View.OVER_SCROLL_ALWAYS);
        input.setPadding(dp(12), dp(10), dp(12), dp(10));
        container.addView(input, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(220)
        ));

        new AlertDialog.Builder(this)
                .setTitle("Import Sync Code")
                .setView(container)
                .setNegativeButton("Cancel", null)
                .setPositiveButton("Import", (dialog, which) -> importSyncCode(input.getText().toString()))
                .show();
    }

    private void importSyncCode(String rawCode) {
        try {
            String value = rawCode == null ? "" : rawCode.trim();
            if (value.startsWith("AGENTHUB_SYNC_V1:")) {
                value = value.substring("AGENTHUB_SYNC_V1:".length());
            }
            value = value.replaceAll("\\s+", "");
            if (value.isEmpty()) throw new Exception("empty sync code");
            String json = new String(Base64.decode(value, Base64.DEFAULT), StandardCharsets.UTF_8);
            JSONObject payload = new JSONObject(json);
            JSONObject home = payload.optJSONObject("home");
            if (home == null) home = payload;
            applyImportedHomeState(home);
        } catch (Exception error) {
            setStatus("Import failed: " + error.getMessage(), true);
        }
    }

    private void applyImportedHomeState(JSONObject home) throws Exception {
        JSONObject profile = home.optJSONObject("profile");
        String account = profile != null ? profile.optString("accountId", "offline-sync") : "offline-sync";
        String displayName = profile != null ? profile.optString("displayName", account) : account;
        String syncedAt = home.optString("syncedAt", String.valueOf(System.currentTimeMillis()));
        prefs.edit()
                .putString(PREF_ACCOUNT, account)
                .putString(PREF_DISPLAY_NAME, displayName)
                .putString(PREF_OFFLINE_HOME, home.toString())
                .putString(PREF_OFFLINE_SYNCED_AT, syncedAt)
                .apply();
        lastHomeState = home;
        showHomeScreen(home);
        showInlineMessage("Imported desktop sync snapshot");
    }

    private JSONObject loadOfflineHomeState() {
        String stored = prefs.getString(PREF_OFFLINE_HOME, "");
        if (stored == null || stored.trim().isEmpty()) return null;
        try {
            return new JSONObject(stored);
        } catch (Exception ignored) {
            return null;
        }
    }

    private boolean isOfflineSnapshotMode() {
        return prefs.getString(PREF_OFFLINE_HOME, "").trim().length() > 0;
    }

    private void clearOfflineSnapshot() {
        prefs.edit()
                .remove(PREF_OFFLINE_HOME)
                .remove(PREF_OFFLINE_SYNCED_AT)
                .apply();
    }

    private void loginAndSync() {
        String account = accountInput.getText().toString().trim();
        if (account.isEmpty()) {
            setStatus("请先输入账号。", true);
            return;
        }
        if (TEST_ACCOUNT_CODE.equals(account)) {
            enterTestHome();
            return;
        }
        String serverUrl = resolveServerUrl();
        clearOfflineSnapshot();
        prefs.edit()
                .putString(PREF_SERVER_URL, serverUrl)
                .putString(PREF_ACCOUNT, account)
                .apply();
        setStatus("正在同步电脑端用户信息...", false);

        executor.execute(() -> {
            try {
                JSONObject response = loginWithFallback(account, serverUrl);
                JSONObject profile = response.getJSONObject("profile");
                prefs.edit()
                        .putString(PREF_DISPLAY_NAME, profile.optString("displayName", account))
                        .apply();
                ui.post(() -> {
                    lastHomeState = response;
                    showHomeScreen(response);
                });
            } catch (Exception error) {
                ui.post(() -> setStatus("同步失败：" + error.getMessage(), true));
            }
        });
    }

    private void enterTestHome() {
        JSONObject testHome = buildTestHomeState();
        clearOfflineSnapshot();
        prefs.edit()
                .putString(PREF_ACCOUNT, TEST_ACCOUNT_CODE)
                .putString(PREF_DISPLAY_NAME, "AgentHub Test")
                .apply();
        lastHomeState = testHome;
        showHomeScreen(testHome);
    }

    private JSONObject buildTestHomeState() {
        try {
            JSONObject profile = new JSONObject();
            profile.put("account", TEST_ACCOUNT_CODE);
            profile.put("displayName", "AgentHub Test");
            profile.put("email", "test@agenthub.local");
            profile.put("projectName", "Byte_cp");
            profile.put("desktopSynced", false);

            JSONArray contacts = new JSONArray();
            contacts.put(testContact("claude-code", "Claude Code", "CC"));
            contacts.put(testContact("codex", "Codex", "CX"));
            contacts.put(testContact("opencode", "OpenCode", "OC"));

            JSONArray conversations = new JSONArray();
            conversations.put(testConversation(
                    "test-agent-group",
                    "AgentHub Test Group",
                    "Claude Code, Codex and OpenCode are ready for the mobile demo.",
                    2,
                    "CC"
            ));
            conversations.put(testConversation(
                    "test-codex",
                    "Codex Coding Chat",
                    "Tap + to create a local demo chat, or refresh to keep this test home.",
                    0,
                    "CX"
            ));
            conversations.put(testConversation(
                    "test-release",
                    "Release Review",
                    "APK, Word document and source package are prepared.",
                    1,
                    "AI"
            ));

            JSONObject home = new JSONObject();
            home.put("profile", profile);
            home.put("contacts", contacts);
            home.put("conversations", conversations);
            home.put("state", new JSONObject());
            home.put("syncedAt", "2026-06-09T20:10:00.000Z");
            return home;
        } catch (Exception error) {
            return new JSONObject();
        }
    }

    private JSONObject testContact(String id, String name, String avatar) throws Exception {
        JSONObject contact = new JSONObject();
        contact.put("id", id);
        contact.put("name", name);
        contact.put("avatar", avatar);
        contact.put("platform", "test");
        contact.put("status", "online");
        return contact;
    }

    private JSONObject testConversation(String id, String title, String lastMessage, int pending, String avatar) throws Exception {
        JSONObject conversation = new JSONObject();
        conversation.put("id", id);
        conversation.put("title", title);
        conversation.put("lastMessage", lastMessage);
        conversation.put("updatedAt", "2026-06-09T20:10:00.000Z");
        conversation.put("pendingApprovals", pending);
        conversation.put("agentAvatars", new JSONArray().put(avatar));
        return conversation;
    }

    private boolean isTestAccount() {
        return TEST_ACCOUNT_CODE.equals(prefs.getString(PREF_ACCOUNT, ""));
    }

    private void showHomeScreen(JSONObject homeState) {
        currentScreen = "home";
        webView = null;
        root = baseRoot();

        LinearLayout topBar = horizontal();
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setPadding(dp(18), 0, dp(14), 0);
        topBar.setBackgroundColor(Color.rgb(237, 237, 237));
        root.addView(topBar, fullWidth(dp(62), 0, 0, 0, 0));

        TextView title = label("AgentHub", 22, Color.rgb(25, 25, 25), true);
        topBar.addView(title, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));

        Button helpButton = iconButton("?");
        helpButton.setOnClickListener(view -> showHelpDialog());
        topBar.addView(helpButton, new LinearLayout.LayoutParams(dp(48), dp(48)));

        Button plusButton = iconButton("+");
        plusButton.setTextSize(30);
        plusButton.setOnClickListener(view -> showNewChatDialog());
        topBar.addView(plusButton, new LinearLayout.LayoutParams(dp(48), dp(48)));

        LinearLayout profile = horizontal();
        profile.setGravity(Gravity.CENTER_VERTICAL);
        profile.setPadding(dp(14), dp(12), dp(14), dp(12));
        profile.setBackground(rounded(Color.WHITE, 0, 0));
        root.addView(profile, fullWidth(ViewGroup.LayoutParams.WRAP_CONTENT, 0, 0, 0, dp(1)));

        TextView avatar = label(initials(prefs.getString(PREF_DISPLAY_NAME, "AH")), 18, Color.WHITE, true);
        avatar.setGravity(Gravity.CENTER);
        avatar.setBackground(rounded(Color.rgb(7, 193, 96), 10, 0));
        profile.addView(avatar, new LinearLayout.LayoutParams(dp(48), dp(48)));

        LinearLayout profileTexts = vertical();
        profileTexts.setPadding(dp(12), 0, 0, 0);
        profileName = label(prefs.getString(PREF_DISPLAY_NAME, "AgentHub 用户"), 17, Color.rgb(25, 25, 25), true);
        profileMeta = label("等待同步电脑端资料", 13, Color.rgb(110, 110, 110), false);
        profileTexts.addView(profileName);
        profileTexts.addView(profileMeta);
        profile.addView(profileTexts, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));

        Button refresh = secondaryButton("刷新");
        Button importButton = secondaryButton("Import");
        importButton.setOnClickListener(view -> showImportSyncCodeDialog());
        profile.addView(importButton, new LinearLayout.LayoutParams(dp(76), dp(42)));

        refresh.setOnClickListener(view -> syncHome(true));
        profile.addView(refresh, new LinearLayout.LayoutParams(dp(76), dp(42)));

        ScrollView scroll = new ScrollView(this);
        conversationList = vertical();
        scroll.addView(conversationList);
        root.addView(scroll, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1
        ));

        LinearLayout bottom = horizontal();
        bottom.setGravity(Gravity.CENTER);
        bottom.setPadding(dp(10), dp(6), dp(10), dp(8));
        bottom.setBackgroundColor(Color.WHITE);
        root.addView(bottom, fullWidth(dp(60), 0, 0, 0, 0));
        bottom.addView(tabLabel("消息", "messages"), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1));
        bottom.addView(tabLabel("Agent", "agents"), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1));
        bottom.addView(tabLabel("我的", "mine"), new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1));

        statusText = label("", 12, Color.rgb(96, 96, 96), false);
        setContentView(root);
        if (homeState != null) {
            lastHomeState = homeState;
            renderHome(homeState);
        } else if (lastHomeState != null) {
            renderHome(lastHomeState);
        }
    }

    private void syncHome(boolean showToast) {
        String account = prefs.getString(PREF_ACCOUNT, "");
        if (isOfflineSnapshotMode()) {
            if (lastHomeState == null) lastHomeState = loadOfflineHomeState();
            if (lastHomeState != null) renderHome(lastHomeState);
            if (showToast) {
                showInlineMessage("Offline snapshot mode: import a new sync code to refresh");
                showImportSyncCodeDialog();
            }
            return;
        }
        if (TEST_ACCOUNT_CODE.equals(account)) {
            JSONObject testHome = lastHomeState != null ? lastHomeState : buildTestHomeState();
            lastHomeState = testHome;
            renderHome(testHome);
            if (showToast) showInlineMessage("Test account 000 is using local demo data");
            return;
        }
        String serverUrl = resolveServerUrl();
        executor.execute(() -> {
            try {
                JSONObject response = syncHomeWithFallback(account, serverUrl);
                JSONObject profile = response.getJSONObject("profile");
                prefs.edit()
                        .putString(PREF_DISPLAY_NAME, profile.optString("displayName", account))
                        .apply();
                ui.post(() -> {
                    lastHomeState = response;
                    renderHome(response);
                    if (showToast) showInlineMessage("已同步电脑端会话");
                });
            } catch (Exception error) {
                ui.post(() -> showInlineMessage("同步失败：" + error.getMessage()));
            }
        });
    }

    private void renderHome(JSONObject homeState) {
        JSONObject profile = homeState.optJSONObject("profile");
        if (profile != null) {
            profileName.setText(profile.optString("displayName", "AgentHub 用户"));
            String synced = isOfflineSnapshotMode()
                    ? "Offline snapshot " + prefs.getString(PREF_OFFLINE_SYNCED_AT, "")
                    : (profile.optBoolean("desktopSynced", false) ? "Desktop synced" : "Local demo account");
            profileMeta.setText(synced + " · " + profile.optString("projectName", "Byte_cp"));
        }

        conversationList.removeAllViews();
        if ("agents".equals(currentHomeTab)) {
            renderAgentsTab(homeState);
        } else if ("mine".equals(currentHomeTab)) {
            renderMineTab(homeState);
        } else {
            renderMessagesTab(homeState);
        }
    }

    private void renderMessagesTab(JSONObject homeState) {
        TextView section = label("消息", 14, Color.rgb(115, 115, 115), false);
        section.setPadding(dp(18), dp(12), dp(18), dp(6));
        conversationList.addView(section);

        JSONArray conversations = homeState.optJSONArray("conversations");
        if (conversations == null || conversations.length() == 0) {
            LinearLayout empty = vertical();
            empty.setGravity(Gravity.CENTER);
            empty.setPadding(dp(20), dp(48), dp(20), dp(48));
            empty.addView(label("还没有 Agent 会话", 17, Color.rgb(60, 60, 60), true));
            empty.addView(label("点右上角 + 新建群聊或单聊。", 14, Color.rgb(120, 120, 120), false));
            conversationList.addView(empty);
            return;
        }

        for (int i = 0; i < conversations.length(); i++) {
            JSONObject conversation = conversations.optJSONObject(i);
            if (conversation != null) conversationList.addView(conversationRow(conversation));
        }
    }

    private void renderAgentsTab(JSONObject homeState) {
        TextView section = label("Agent", 14, Color.rgb(115, 115, 115), false);
        section.setPadding(dp(18), dp(12), dp(18), dp(6));
        conversationList.addView(section);

        JSONArray contacts = homeState.optJSONArray("contacts");
        if (contacts == null || contacts.length() == 0) {
            LinearLayout empty = vertical();
            empty.setGravity(Gravity.CENTER);
            empty.setPadding(dp(20), dp(48), dp(20), dp(48));
            empty.addView(label("还没有 Agent 联系人", 17, Color.rgb(60, 60, 60), true));
            empty.addView(label("同步后会在这里显示可协作的 Agent。", 14, Color.rgb(120, 120, 120), false));
            conversationList.addView(empty);
            return;
        }

        for (int i = 0; i < contacts.length(); i++) {
            JSONObject contact = contacts.optJSONObject(i);
            if (contact != null) conversationList.addView(agentRow(contact));
        }
    }

    private void renderMineTab(JSONObject homeState) {
        JSONObject profile = homeState.optJSONObject("profile");
        LinearLayout card = vertical();
        card.setPadding(dp(18), dp(18), dp(18), dp(18));
        card.setBackgroundColor(Color.WHITE);
        conversationList.addView(card, fullWidth(ViewGroup.LayoutParams.WRAP_CONTENT, 0, dp(12), 0, dp(1)));

        card.addView(label(profile != null ? profile.optString("displayName", "AgentHub 用户") : "AgentHub 用户", 20, Color.rgb(25, 25, 25), true));
        addInfoLine(card, "账号", profile != null ? profile.optString("account", prefs.getString(PREF_ACCOUNT, "")) : prefs.getString(PREF_ACCOUNT, ""));
        addInfoLine(card, "项目", profile != null ? profile.optString("projectName", "Byte_cp") : "Byte_cp");
        addInfoLine(card, "Sync", isOfflineSnapshotMode() ? "Offline sync code snapshot" : (isTestAccount() ? "Local test data" : "Online/LAN sync"));
        addInfoLine(card, "Tip", isOfflineSnapshotMode() ? "Tap Import or Refresh, then paste a new desktop sync code to update." : "Use account 000 for local demo mode.");
    }

    private View agentRow(JSONObject contact) {
        LinearLayout row = horizontal();
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(14), dp(12), dp(12), dp(12));
        row.setBackgroundColor(Color.WHITE);

        String name = contact.optString("name", "Agent");
        String avatarText = contact.optString("avatar", initials(name));
        TextView avatar = label(avatarText, 17, Color.WHITE, true);
        avatar.setGravity(Gravity.CENTER);
        avatar.setBackground(rounded(Color.rgb(7, 193, 96), 9, 0));
        row.addView(avatar, new LinearLayout.LayoutParams(dp(50), dp(50)));

        LinearLayout center = vertical();
        center.setPadding(dp(12), 0, dp(8), 0);
        center.addView(label(name, 17, Color.rgb(25, 25, 25), true));
        center.addView(label(contact.optString("platform", "agent") + " · " + contact.optString("status", "ready"), 13, Color.rgb(118, 118, 118), false));
        row.addView(center, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));

        Button chat = secondaryButton("聊天");
        chat.setOnClickListener(view -> createConversation("single"));
        row.addView(chat, new LinearLayout.LayoutParams(dp(72), dp(42)));
        return row;
    }

    private void addInfoLine(LinearLayout parent, String name, String value) {
        TextView line = label(name + "  " + value, 15, Color.rgb(80, 80, 80), false);
        line.setPadding(0, dp(10), 0, 0);
        parent.addView(line);
    }

    private View conversationRow(JSONObject conversation) {
        LinearLayout row = horizontal();
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(14), dp(12), dp(12), dp(12));
        row.setBackgroundColor(Color.WHITE);

        String title = conversation.optString("title", "Agent 会话");
        JSONArray avatars = conversation.optJSONArray("agentAvatars");
        String avatarText = avatars != null && avatars.length() > 0 ? avatars.optString(0, "AI") : initials(title);
        TextView avatar = label(avatarText, 17, Color.WHITE, true);
        avatar.setGravity(Gravity.CENTER);
        avatar.setBackground(rounded(Color.rgb(7, 193, 96), 9, 0));
        row.addView(avatar, new LinearLayout.LayoutParams(dp(50), dp(50)));

        LinearLayout center = vertical();
        center.setPadding(dp(12), 0, dp(8), 0);
        TextView titleView = label(title, 17, Color.rgb(25, 25, 25), true);
        TextView messageView = label(conversation.optString("lastMessage", "点开开始协作"), 13, Color.rgb(118, 118, 118), false);
        messageView.setSingleLine(true);
        center.addView(titleView);
        center.addView(messageView);
        row.addView(center, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));

        LinearLayout right = vertical();
        right.setGravity(Gravity.RIGHT | Gravity.CENTER_VERTICAL);
        right.addView(label(shortTime(conversation.optString("updatedAt", "")), 12, Color.rgb(145, 145, 145), false));
        int pending = conversation.optInt("pendingApprovals", 0);
        if (pending > 0) {
            TextView badge = label(String.valueOf(pending), 12, Color.WHITE, true);
            badge.setGravity(Gravity.CENTER);
            badge.setBackground(rounded(Color.rgb(250, 81, 81), 10, 0));
            right.addView(badge, new LinearLayout.LayoutParams(dp(24), dp(22)));
        }
        row.addView(right, new LinearLayout.LayoutParams(dp(58), ViewGroup.LayoutParams.WRAP_CONTENT));

        row.setOnClickListener(view -> openConversation(conversation.optString("id"), title));
        return row;
    }

    private void showNewChatDialog() {
        final String[] items = {"新建 Agent 群聊", "新建 Agent 单聊", "打开完整工作台"};
        new AlertDialog.Builder(this)
                .setTitle("新建聊天")
                .setItems(items, (dialog, which) -> {
                    if (which == 0) createConversation("group");
                    else if (which == 1) createConversation("single");
                    else openConversation("", "AgentHub 工作台");
                })
                .show();
    }

    private void createConversation(String mode) {
        if (lastHomeState == null) {
            showInlineMessage("请先同步会话列表");
            return;
        }
        if (isTestAccount()) {
            addLocalTestConversation(mode);
            return;
        }
        String serverUrl = resolveServerUrl();
        executor.execute(() -> {
            try {
                JSONArray contacts = lastHomeState.optJSONArray("contacts");
                JSONArray agentIds = new JSONArray();
                if (contacts != null) {
                    for (int i = 0; i < contacts.length(); i++) {
                        JSONObject contact = contacts.optJSONObject(i);
                        if (contact == null) continue;
                        agentIds.put(contact.optString("id"));
                        if ("single".equals(mode)) break;
                    }
                }
                JSONObject body = new JSONObject();
                body.put("title", "single".equals(mode) ? "新的 Agent 单聊" : "新的 Agent 群聊");
                body.put("mode", mode);
                body.put("agentIds", agentIds);
                JSONObject response = requestJson("POST", apiUrl(serverUrl, "/api/conversations"), body);
                JSONObject conversation = response.getJSONObject("conversation");
                ui.post(() -> {
                    syncHome(false);
                    openConversation(conversation.optString("id"), conversation.optString("title", "Agent 会话"));
                });
            } catch (Exception error) {
                ui.post(() -> showInlineMessage("新建失败：" + error.getMessage()));
            }
        });
    }

    private void addLocalTestConversation(String mode) {
        try {
            JSONArray conversations = lastHomeState.optJSONArray("conversations");
            if (conversations == null) {
                conversations = new JSONArray();
                lastHomeState.put("conversations", conversations);
            }
            JSONObject conversation = testConversation(
                    "test-" + System.currentTimeMillis(),
                    "single".equals(mode) ? "Test Agent Chat" : "Test Agent Group",
                    "Local demo conversation created by account 000.",
                    0,
                    "AI"
            );
            JSONArray next = new JSONArray();
            next.put(conversation);
            for (int i = 0; i < conversations.length(); i++) {
                JSONObject item = conversations.optJSONObject(i);
                if (item != null) next.put(item);
            }
            lastHomeState.put("conversations", next);
            renderHome(lastHomeState);
            showInlineMessage("Local demo chat created");
        } catch (Exception error) {
            showInlineMessage("Unable to create local demo chat: " + error.getMessage());
        }
    }

    private void openConversation(String conversationId, String title) {
        currentScreen = "chat";
        currentConversationId = conversationId == null ? "" : conversationId;
        root = baseRoot();

        LinearLayout header = horizontal();
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setPadding(dp(8), dp(8), dp(8), dp(8));
        header.setBackgroundColor(Color.rgb(237, 237, 237));
        root.addView(header, fullWidth(dp(56), 0, 0, 0, 0));

        Button back = iconButton("‹");
        back.setTextSize(30);
        back.setOnClickListener(view -> showHomeScreen(lastHomeState));
        header.addView(back, new LinearLayout.LayoutParams(dp(46), dp(42)));

        TextView titleView = label(title, 18, Color.rgb(25, 25, 25), true);
        titleView.setSingleLine(true);
        header.addView(titleView, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));

        Button help = iconButton("?");
        help.setOnClickListener(view -> showHelpDialog());
        header.addView(help, new LinearLayout.LayoutParams(dp(42), dp(42)));

        Button reload = iconButton("↻");
        reload.setOnClickListener(view -> {
            if (webView != null) {
                showInlineMessage("正在重新查找 AgentHub...");
                webView.loadDataWithBaseURL("about:blank", connectionLoadingHtml(), "text/html", "UTF-8", null);
                loadConversationWithFallback(currentConversationId);
            }
        });
        header.addView(reload, new LinearLayout.LayoutParams(dp(42), dp(42)));

        statusText = label("", 12, Color.rgb(96, 96, 96), false);
        if (hasOfflineSnapshot() && !currentConversationId.isEmpty()) {
            renderOfflineConversation(currentConversationId);
            setContentView(root);
            showInlineMessage("Showing imported desktop conversation");
            return;
        }

        webView = new WebView(this);
        configureWebView();
        root.addView(webView, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1
        ));
        setContentView(root);

        showInlineMessage("正在查找同 WiFi AgentHub...");
        webView.loadDataWithBaseURL(
                "about:blank",
                connectionLoadingHtml(),
                "text/html",
                "UTF-8",
                null
        );
        loadConversationWithFallback(conversationId);
    }

    private boolean hasOfflineSnapshot() {
        return lastHomeState != null && lastHomeState.optJSONObject("state") != null;
    }

    private void renderOfflineConversation(String conversationId) {
        ScrollView scroll = new ScrollView(this);
        LinearLayout list = vertical();
        list.setPadding(dp(14), dp(14), dp(14), dp(18));
        scroll.addView(list);
        root.addView(scroll, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1
        ));

        JSONArray messages = offlineConversationMessages(conversationId);
        if (messages.length() == 0) {
            LinearLayout empty = vertical();
            empty.setGravity(Gravity.CENTER);
            empty.setPadding(dp(18), dp(80), dp(18), dp(80));
            empty.addView(label("No synced messages yet", 18, Color.rgb(25, 25, 25), true));
            empty.addView(label("This conversation exists in the imported desktop snapshot, but it has no message history in the sync package.", 14, Color.rgb(110, 110, 110), false));
            list.addView(empty, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
            ));
            return;
        }

        for (int i = 0; i < messages.length(); i++) {
            JSONObject message = messages.optJSONObject(i);
            if (message != null) list.addView(offlineMessageBubble(message));
        }
    }

    private JSONArray offlineConversationMessages(String conversationId) {
        JSONArray result = new JSONArray();
        JSONObject state = lastHomeState == null ? null : lastHomeState.optJSONObject("state");
        JSONArray messages = state == null ? null : state.optJSONArray("messages");
        if (messages == null) return result;
        for (int i = 0; i < messages.length(); i++) {
            JSONObject message = messages.optJSONObject(i);
            if (message == null) continue;
            if (conversationId.equals(message.optString("conversationId"))) result.put(message);
        }
        return result;
    }

    private View offlineMessageBubble(JSONObject message) {
        boolean fromUser = "user".equals(message.optString("role"));
        LinearLayout outer = vertical();
        outer.setGravity(fromUser ? Gravity.RIGHT : Gravity.LEFT);
        outer.setPadding(0, dp(5), 0, dp(7));

        TextView meta = label(message.optString("senderName", fromUser ? "User" : "Agent") + " · " + shortTime(message.optString("createdAt", "")), 12, Color.rgb(120, 120, 120), false);
        meta.setGravity(fromUser ? Gravity.RIGHT : Gravity.LEFT);
        outer.addView(meta, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        TextView body = label(message.optString("text", ""), 15, Color.rgb(25, 25, 25), false);
        body.setPadding(dp(12), dp(9), dp(12), dp(9));
        body.setBackground(rounded(fromUser ? Color.rgb(149, 236, 105) : Color.WHITE, 10, Color.rgb(225, 225, 225)));
        body.setMaxWidth(dp(300));
        LinearLayout.LayoutParams bodyParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        );
        outer.addView(body, bodyParams);

        JSONArray artifacts = message.optJSONArray("artifacts");
        if (artifacts != null && artifacts.length() > 0) {
            TextView artifact = label("Artifacts: " + artifacts.length(), 12, Color.rgb(80, 120, 170), true);
            artifact.setPadding(dp(10), dp(5), dp(10), dp(5));
            artifact.setBackground(rounded(Color.rgb(235, 244, 255), 8, Color.rgb(190, 220, 255)));
            outer.addView(artifact, new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
            ));
        }
        return outer;
    }

    private void loadConversationWithFallback(String conversationId) {
        String serverUrl = resolveServerUrl();
        executor.execute(() -> {
            String reachableUrl = null;
            if (!isPlaceholderSyncServer(serverUrl) && isAgentHubSyncServer(serverUrl)) {
                reachableUrl = serverUrl;
            }
            if (reachableUrl == null) {
                reachableUrl = discoverLanAgentHubServer();
            }
            String finalReachableUrl = reachableUrl;
            ui.post(() -> {
                if (webView == null || !"chat".equals(currentScreen)) return;
                if (finalReachableUrl == null) {
                    showConnectionHelp();
                    return;
                }
                prefs.edit().putString(PREF_SERVER_URL, finalReachableUrl).apply();
                showInlineMessage("已连接同 WiFi AgentHub");
                webView.loadUrl(conversationUrl(finalReachableUrl, conversationId));
            });
        });
    }

    private String conversationUrl(String serverUrl, String conversationId) {
        String url = normalizeUrl(serverUrl);
        if (conversationId != null && !conversationId.trim().isEmpty() && !conversationId.startsWith("test-")) {
            url = url + "?conversation=" + Uri.encode(conversationId) + "&mobile=1";
        } else {
            url = url + "?mobile=1";
        }
        return url;
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(false);

        webView.addJavascriptInterface(new AgentHubMobileBridge(), "AgentHubMobile");
        webView.setWebChromeClient(new WebChromeClient());
        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> openExternalDownload(url));
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                showInlineMessage("正在打开聊天...");
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                showInlineMessage("已连接 AgentHub");
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showConnectionHelp();
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
                showInlineMessage("SSL 错误：演示环境请使用本地 HTTP 或可信 HTTPS。");
            }
        });
    }

    private final class AgentHubMobileBridge {
        @JavascriptInterface
        public void connectManualIp(String rawInput) {
            connectManualIpFromWebView(rawInput);
        }
    }

    private void connectManualIpFromWebView(String rawInput) {
        List<String> candidates = manualServerCandidates(rawInput);
        if (candidates.isEmpty()) {
            ui.post(() -> showInlineMessage("\u8BF7\u8F93\u5165\u7535\u8111 IP"));
            return;
        }
        ui.post(() -> showInlineMessage("\u6B63\u5728\u8FDE\u63A5 " + candidates.get(0)));
        executor.execute(() -> {
            ManualConnectResult result = findManualAgentHubServer(candidates);
            ui.post(() -> {
                if (webView == null || !"chat".equals(currentScreen)) return;
                if (!result.connected) {
                    showInlineMessage("\u8FDE\u63A5\u5931\u8D25\uFF0C\u8BF7\u786E\u8BA4\u7535\u8111\u7AEF\u5DF2\u6253\u5F00\u5E76\u5141\u8BB8\u9632\u706B\u5899\u901A\u4FE1");
                    showConnectionHelp(rawInput, result.message);
                    return;
                }
                prefs.edit().putString(PREF_SERVER_URL, result.url).apply();
                showInlineMessage("\u5DF2\u8FDE\u63A5 " + result.url);
                webView.loadUrl(conversationUrl(result.url, currentConversationId));
            });
        });
    }

    private String manualServerUrl(String rawInput) {
        List<String> candidates = manualServerCandidates(rawInput);
        return candidates.isEmpty() ? null : candidates.get(0);
    }

    private List<String> manualServerCandidates(String rawInput) {
        List<String> candidates = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        String value = rawInput == null ? "" : rawInput.trim().replace('\uFF1A', ':');
        if (value.isEmpty()) return candidates;
        int slash = value.indexOf('/');
        if (!value.startsWith("http://") && !value.startsWith("https://") && slash >= 0) {
            value = value.substring(0, slash);
        }
        if (!value.startsWith("http://") && !value.startsWith("https://")) {
            if (value.contains(":")) {
                addManualCandidate(candidates, seen, "http://" + value);
            } else {
                addManualCandidate(candidates, seen, "http://" + value + ":4320");
                addManualCandidate(candidates, seen, "http://" + value + ":4317");
            }
            return candidates;
        }
        addManualCandidate(candidates, seen, value);
        try {
            URL url = new URL(value);
            String host = url.getHost();
            if (host != null && !host.isEmpty()) {
                addManualCandidate(candidates, seen, url.getProtocol() + "://" + host + ":4320");
                addManualCandidate(candidates, seen, url.getProtocol() + "://" + host + ":4317");
            }
        } catch (Exception ignored) {
        }
        return candidates;
    }

    private void addManualCandidate(List<String> candidates, Set<String> seen, String value) {
        String candidate = normalizeUrl(value);
        if (seen.add(candidate)) candidates.add(candidate);
    }

    private ManualConnectResult findManualAgentHubServer(List<String> candidates) {
        StringBuilder attempted = new StringBuilder();
        for (String candidate : candidates) {
            String error = agentHubPingError(candidate, 1800, 3000);
            attempted.append("<li><code>").append(escapeHtml(candidate)).append("</code>");
            if (error == null) {
                attempted.append(" - OK</li>");
                return ManualConnectResult.connected(candidate);
            }
            attempted.append(" - ").append(escapeHtml(error)).append("</li>");
        }
        return ManualConnectResult.failed("<b>&#36830;&#25509;&#22833;&#36133;</b><br>&#24050;&#23581;&#35797;&#65306;<ol>"
                + attempted + "</ol><small>&#22914;&#26524;&#30005;&#33041;&#31471;&#25353;&#38062;&#26174;&#31034;&#30340;&#22320;&#22336;&#27809;&#26377;&#21464;&#65292;&#22823;&#27010;&#26159; Windows &#38450;&#28779;&#22681;&#25110;&#36335;&#30001;&#22120; AP &#38548;&#31163;&#22312;&#25318;&#25130;&#12290;</small>");
    }

    private String connectionLoadingHtml() {
        return "<!doctype html><html><head><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
                + "<style>body{font-family:sans-serif;margin:24px;color:#182230;background:#f5f7fb;line-height:1.5}.dot{width:10px;height:10px;border-radius:999px;background:#07c160;display:inline-block;margin-right:8px}</style>"
                + "</head><body><h2><span class=\"dot\"></span>正在连接 AgentHub</h2>"
                + "<p>App 正在同一个 WiFi 内自动查找电脑端同步服务，不需要手动填写 IP 地址。</p></body></html>";
    }

    private String manualConnectionHelpHtml() {
        return manualConnectionHelpHtml("", "");
    }

    private String manualConnectionHelpHtml(String rawInput, String statusHtml) {
        String safeInput = escapeHtml(rawInput == null ? "" : rawInput.trim());
        String statusBlock = statusHtml == null || statusHtml.trim().isEmpty()
                ? ""
                : "<div class=\"status\">" + statusHtml + "</div>";
        return "<!doctype html><html><head><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
                + "<style>body{font-family:sans-serif;margin:24px;color:#182230;background:#f5f7fb}li{margin:10px 0;line-height:1.5}.manual{margin-top:28px;padding:16px;background:#fff;border:1px solid #d9dee7;border-radius:10px}.row{display:flex;gap:8px;margin-top:10px}input{flex:1;min-width:0;font-size:16px;padding:12px;border:1px solid #cfd6e3;border-radius:8px}button{font-size:16px;border:0;border-radius:8px;background:#07c160;color:#fff;padding:0 16px}small{display:block;color:#6b7280;margin-top:8px;line-height:1.4}.status{margin-top:12px;padding:10px;border-radius:8px;background:#fff7ed;border:1px solid #fed7aa;color:#7c2d12;font-size:14px;line-height:1.5}.status code{font-size:12px;word-break:break-all}</style>"
                + "</head><body><h2>&#21516; WiFi &#26410;&#21457;&#29616; AgentHub</h2><p>&#24403;&#21069;&#27979;&#35797;&#29256;&#20250;&#33258;&#21160;&#25195;&#25551;&#21516;&#19968; WiFi &#20869;&#30340;&#30005;&#33041;&#31471;&#21516;&#27493;&#26381;&#21153;&#12290;</p><ol>"
                + "<li>&#30830;&#35748;&#30005;&#33041;&#31471; Pepa Code Shell &#24050;&#25171;&#24320;&#12290;</li>"
                + "<li>&#28857;&#20987;&#30005;&#33041;&#31471; &#25163;&#26426;&#21516;&#27493;&#22320;&#22336;&#65292;&#22797;&#21046;&#24403;&#21069;&#26174;&#31034;&#30340;&#22320;&#22336;&#12290;</li>"
                + "<li>&#22914;&#26524; Windows &#38450;&#28779;&#22681;&#24377;&#31383;&#20986;&#29616;&#65292;&#35831;&#20801;&#35768;&#22312;&#19987;&#29992;&#32593;&#32476;&#36890;&#20449;&#12290;</li>"
                + "<li>&#30830;&#35748;&#25163;&#26426;&#21644;&#30005;&#33041;&#22312;&#21516;&#19968;&#20010; WiFi&#65292;&#19988;&#27809;&#26377;&#24320;&#21551; AP &#38548;&#31163;/&#35775;&#23458;&#32593;&#32476;&#38548;&#31163;&#12290;</li>"
                + "</ol><div class=\"manual\"><b>&#25163;&#21160;&#36755;&#20837;&#30005;&#33041; IP</b><div class=\"row\"><input id=\"computerIp\" placeholder=\"&#20363;&#22914; 10.x.x.x\" inputmode=\"decimal\" value=\"" + safeInput + "\"><button onclick=\"connect()\">&#36830;&#25509;</button></div><small>&#19981;&#29992;&#22635;&#31471;&#21475;&#65292;App &#20250;&#33258;&#21160;&#23581;&#35797; 4320 &#21644; 4317&#65307;&#20063;&#21487;&#20197;&#30452;&#25509;&#31896;&#36148;&#30005;&#33041;&#31471;&#26174;&#31034;&#30340;&#23436;&#25972;&#22320;&#22336;&#12290;</small><small id=\"manualStatus\"></small>" + statusBlock + "</div>"
                + "<script>function connect(){var input=document.getElementById('computerIp');var status=document.getElementById('manualStatus');var value=(input.value||'').trim();if(!value){status.textContent='&#35831;&#36755;&#20837;&#30005;&#33041; IP';return;}status.textContent='&#27491;&#22312;&#36830;&#25509; '+value+' ...';if(window.AgentHubMobile){window.AgentHubMobile.connectManualIp(value);}}</script></body></html>";
    }

    private void showConnectionHelp() {
        showConnectionHelp("", "");
    }

    private void showConnectionHelp(String rawInput, String statusHtml) {
        if (webView != null) {
            webView.loadDataWithBaseURL("about:blank", manualConnectionHelpHtml(rawInput, statusHtml), "text/html", "UTF-8", null);
            return;
        }
        String html = "<!doctype html><html><head><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
                + "<style>body{font-family:sans-serif;margin:24px;color:#182230;background:#f5f7fb}code{background:#fff;padding:2px 5px;border:1px solid #d9dee7;border-radius:4px}li{margin:10px 0;line-height:1.5}</style>"
                + "</head><body><h2>&#21516;&#27493;&#26381;&#21153;&#26242;&#19981;&#21487;&#29992;</h2><p>App &#24050;&#37197;&#32622;&#20026;&#20113;&#21516;&#27493;&#27169;&#24335;&#65292;&#19981;&#38656;&#35201;&#22635;&#20889;&#23616;&#22495;&#32593;&#22320;&#22336;&#12290;</p><ol>"
                + "<li>&#30830;&#35748;&#25163;&#26426;&#21487;&#20197;&#32852;&#32593;&#12290;</li>"
                + "<li>&#30830;&#35748; AgentHub &#21516;&#27493;&#26381;&#21153;&#24050;&#32463;&#37096;&#32626;&#24182;&#21487;&#35775;&#38382;&#12290;</li>"
                + "<li>&#30830;&#35748;&#25163;&#26426;&#31471;&#21644;&#30005;&#33041;&#31471;&#20351;&#29992;&#21516;&#19968;&#20010;&#36134;&#21495;&#30331;&#24405;&#12290;</li>"
                + "<li>&#36820;&#22238;&#30331;&#24405;&#39029;&#37325;&#26032;&#21516;&#27493;&#12290;</li></ol></body></html>";
        webView.loadDataWithBaseURL("about:blank", html, "text/html", "UTF-8", null);
    }

    private void showHelpDialog() {
        new AlertDialog.Builder(this)
                .setTitle("AgentHub Mobile 使用说明")
                .setMessage("1. 登录页输入电脑端账号或邮箱，点击“同步并进入”。\n\n"
                        + "2. 首页参考微信聊天主界面：每一行是一条 Agent 会话，右上角 + 可以新建群聊或单聊。\n\n"
                        + "3. 点会话进入聊天详情，可继续发送消息、查看产物、批准 Diff、确认部署。\n\n"
                        + "4. App 使用内置云同步地址，不需要填写模拟器地址或电脑局域网 IP。只要手机端和电脑端都能联网，并登录同一账号，就能同步。")
                .setPositiveButton("知道了", null)
                .show();
    }

    private JSONObject requestJson(String method, String url, JSONObject body) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        connection.setConnectTimeout(8000);
        connection.setReadTimeout(12000);
        connection.setRequestMethod(method);
        connection.setRequestProperty("Accept", "application/json");
        if (body != null) {
            byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            connection.setRequestProperty("Content-Length", String.valueOf(bytes.length));
            try (OutputStream stream = connection.getOutputStream()) {
                stream.write(bytes);
            }
        }

        int code = connection.getResponseCode();
        BufferedReader reader = new BufferedReader(new InputStreamReader(
                code >= 200 && code < 300 ? connection.getInputStream() : connection.getErrorStream(),
                StandardCharsets.UTF_8
        ));
        StringBuilder builder = new StringBuilder();
        String line;
        while ((line = reader.readLine()) != null) builder.append(line);
        reader.close();
        if (code < 200 || code >= 300) throw new Exception(builder.toString());
        return new JSONObject(builder.toString());
    }

    private JSONObject loginWithFallback(String account, String serverUrl) throws Exception {
        Exception firstError = null;
        if (!isPlaceholderSyncServer(serverUrl)) {
            try {
                return requestMobileLogin(account, serverUrl);
            } catch (Exception error) {
                firstError = error;
            }
        }
        String lanUrl = discoverLanAgentHubServer();
        if (lanUrl != null) {
            prefs.edit().putString(PREF_SERVER_URL, lanUrl).apply();
            return requestMobileLogin(account, lanUrl);
        }
        if (firstError != null) throw firstError;
        throw new Exception("No AgentHub service found on the same Wi-Fi");
    }

    private JSONObject syncHomeWithFallback(String account, String serverUrl) throws Exception {
        Exception firstError = null;
        if (!isPlaceholderSyncServer(serverUrl)) {
            try {
                return requestMobileHome(account, serverUrl);
            } catch (Exception error) {
                firstError = error;
            }
        }
        String lanUrl = discoverLanAgentHubServer();
        if (lanUrl != null) {
            prefs.edit().putString(PREF_SERVER_URL, lanUrl).apply();
            return requestMobileHome(account, lanUrl);
        }
        if (firstError != null) throw firstError;
        throw new Exception("No AgentHub service found on the same Wi-Fi");
    }

    private JSONObject requestMobileLogin(String account, String serverUrl) throws Exception {
        JSONObject body = new JSONObject();
        body.put("account", account);
        return requestJson("POST", apiUrl(serverUrl, "/api/mobile/login"), body);
    }

    private JSONObject requestMobileHome(String account, String serverUrl) throws Exception {
        String endpoint = "/api/mobile/home?account=" + URLEncoder.encode(account, "UTF-8");
        return requestJson("GET", apiUrl(serverUrl, endpoint), null);
    }

    private boolean isPlaceholderSyncServer(String serverUrl) {
        return serverUrl != null && serverUrl.contains("agenthub-sync.example.com");
    }

    private String discoverLanAgentHubServer() {
        List<String> candidates = lanCandidates();
        if (candidates.isEmpty()) return null;

        ExecutorService scanPool = Executors.newFixedThreadPool(24);
        ExecutorCompletionService<String> completion = new ExecutorCompletionService<>(scanPool);
        int submitted = 0;
        try {
            for (String candidate : candidates) {
                completion.submit((Callable<String>) () -> isAgentHubSyncServer(candidate) ? candidate : "");
                submitted++;
            }
            long deadline = System.currentTimeMillis() + 8000;
            for (int i = 0; i < submitted; i++) {
                long remaining = deadline - System.currentTimeMillis();
                if (remaining <= 0) break;
                Future<String> future = completion.poll(remaining, TimeUnit.MILLISECONDS);
                if (future == null) break;
                String result = future.get();
                if (result != null && !result.isEmpty()) return result;
            }
        } catch (Exception ignored) {
            return null;
        } finally {
            scanPool.shutdownNow();
        }
        return null;
    }

    private List<String> lanCandidates() {
        List<String> candidates = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        try {
            Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
            while (interfaces.hasMoreElements()) {
                NetworkInterface networkInterface = interfaces.nextElement();
                if (!networkInterface.isUp() || networkInterface.isLoopback()) continue;
                Enumeration<InetAddress> addresses = networkInterface.getInetAddresses();
                while (addresses.hasMoreElements()) {
                    InetAddress address = addresses.nextElement();
                    if (!(address instanceof Inet4Address) || !address.isSiteLocalAddress()) continue;
                    byte[] bytes = address.getAddress();
                    int a = bytes[0] & 0xff;
                    int b = bytes[1] & 0xff;
                    int c = bytes[2] & 0xff;
                    int self = bytes[3] & 0xff;
                    String prefix = a + "." + b + "." + c + ".";
                    for (int host = 1; host <= 254; host++) {
                        if (host == self) continue;
                        for (int port : new int[]{4317, 4320}) {
                            String candidate = "http://" + prefix + host + ":" + port + "/";
                            if (seen.add(candidate)) candidates.add(candidate);
                        }
                    }
                }
            }
        } catch (Exception ignored) {
            return candidates;
        }
        return candidates;
    }

    private boolean isAgentHubSyncServer(String serverUrl) {
        return agentHubPingError(serverUrl, 350, 550) == null;
    }

    private String agentHubPingError(String serverUrl, int connectTimeoutMs, int readTimeoutMs) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(apiUrl(serverUrl, "/api/mobile/ping")).openConnection();
            connection.setConnectTimeout(connectTimeoutMs);
            connection.setReadTimeout(readTimeoutMs);
            connection.setRequestMethod("GET");
            connection.setRequestProperty("Accept", "application/json");
            int code = connection.getResponseCode();
            if (code != 200) return "HTTP " + code;
            BufferedReader reader = new BufferedReader(new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8));
            StringBuilder builder = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) builder.append(line);
            reader.close();
            return builder.toString().contains("\"service\":\"agenthub\"") ? null : "not AgentHub";
        } catch (Exception error) {
            String message = error.getMessage();
            return message == null || message.trim().isEmpty() ? error.getClass().getSimpleName() : message;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private String escapeHtml(String value) {
        if (value == null) return "";
        return value.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;")
                .replace("'", "&#39;");
    }

    private static final class ManualConnectResult {
        final boolean connected;
        final String url;
        final String message;

        private ManualConnectResult(boolean connected, String url, String message) {
            this.connected = connected;
            this.url = url;
            this.message = message;
        }

        static ManualConnectResult connected(String url) {
            return new ManualConnectResult(true, url, "");
        }

        static ManualConnectResult failed(String message) {
            return new ManualConnectResult(false, "", message);
        }
    }

    private void openExternalDownload(String url) {
        if (url == null || url.trim().isEmpty()) {
            showInlineMessage("下载链接为空");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        intent.addCategory(Intent.CATEGORY_BROWSABLE);
        try {
            startActivity(intent);
            showInlineMessage("已交给系统浏览器下载");
        } catch (ActivityNotFoundException error) {
            showInlineMessage("没有可打开下载链接的浏览器");
        }
    }

    private String apiUrl(String serverUrl, String endpoint) {
        String base = normalizeUrl(serverUrl);
        String path = endpoint.startsWith("/") ? endpoint.substring(1) : endpoint;
        return base + path;
    }

    private String resolveServerUrl() {
        String stored = prefs.getString(PREF_SERVER_URL, "");
        if (stored != null && !stored.trim().isEmpty()) return normalizeUrl(stored);
        return normalizeUrl(DEFAULT_SYNC_SERVER_URL);
    }

    private String normalizeUrl(String rawUrl) {
        String value = rawUrl == null ? "" : rawUrl.trim();
        if (value.isEmpty()) value = DEFAULT_SYNC_SERVER_URL;
        if (!value.startsWith("http://") && !value.startsWith("https://")) value = "http://" + value;
        if (!value.endsWith("/")) value = value + "/";
        return value;
    }

    private void configureSystemBars() {
        Window window = getWindow();
        window.setStatusBarColor(Color.rgb(237, 237, 237));
        window.setNavigationBarColor(Color.WHITE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
            window.getDecorView().setSystemUiVisibility(flags);
        }
    }

    private LinearLayout baseRoot() {
        LinearLayout layout = vertical();
        layout.setBackgroundColor(Color.rgb(237, 237, 237));
        layout.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
        layout.setPadding(0, topSystemInset(), 0, bottomSystemInset());
        return layout;
    }

    private LinearLayout vertical() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        return layout;
    }

    private LinearLayout horizontal() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.HORIZONTAL);
        return layout;
    }

    private TextView label(String text, int sp, int color, boolean bold) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(sp);
        view.setTextColor(color);
        view.setGravity(Gravity.CENTER_VERTICAL);
        if (bold) view.setTypeface(Typeface.DEFAULT_BOLD);
        return view;
    }

    private EditText input(String hint) {
        EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setTextSize(15);
        input.setHint(hint);
        input.setPadding(dp(12), 0, dp(12), 0);
        input.setBackground(rounded(Color.rgb(248, 248, 248), 8, Color.rgb(220, 220, 220)));
        return input;
    }

    private Button primaryButton(String text) {
        Button button = new Button(this);
        button.setText(text);
        button.setAllCaps(false);
        button.setTextColor(Color.WHITE);
        button.setTextSize(16);
        button.setBackground(rounded(Color.rgb(7, 193, 96), 8, 0));
        return button;
    }

    private Button secondaryButton(String text) {
        Button button = new Button(this);
        button.setText(text);
        button.setAllCaps(false);
        button.setTextColor(Color.rgb(25, 25, 25));
        button.setTextSize(14);
        button.setBackground(rounded(Color.WHITE, 8, Color.rgb(220, 220, 220)));
        return button;
    }

    private Button iconButton(String text) {
        Button button = new Button(this);
        button.setText(text);
        button.setAllCaps(false);
        button.setTextColor(Color.rgb(25, 25, 25));
        button.setTextSize(18);
        button.setGravity(Gravity.CENTER);
        button.setIncludeFontPadding(false);
        button.setMinWidth(0);
        button.setMinHeight(0);
        button.setMinimumWidth(0);
        button.setMinimumHeight(0);
        button.setPadding(0, 0, 0, 0);
        button.setBackgroundColor(Color.TRANSPARENT);
        return button;
    }

    private TextView tabLabel(String text, String tab) {
        boolean active = tab.equals(currentHomeTab);
        TextView label = label(text, 13, active ? Color.rgb(7, 193, 96) : Color.rgb(120, 120, 120), active);
        label.setGravity(Gravity.CENTER);
        label.setPadding(0, dp(8), 0, dp(8));
        label.setOnClickListener(view -> {
            currentHomeTab = tab;
            if (lastHomeState != null) showHomeScreen(lastHomeState);
        });
        return label;
    }

    private LinearLayout.LayoutParams fullWidth(int height, int left, int top, int right, int bottom) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                height
        );
        params.setMargins(left, top, right, bottom);
        return params;
    }

    private GradientDrawable rounded(int color, int radiusDp, int strokeColor) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(color);
        drawable.setCornerRadius(dp(radiusDp));
        if (strokeColor != 0) drawable.setStroke(dp(1), strokeColor);
        return drawable;
    }

    private void setStatus(String text, boolean error) {
        if (statusText == null) return;
        statusText.setText(text);
        statusText.setTextColor(error ? Color.rgb(210, 45, 45) : Color.rgb(82, 82, 82));
    }

    private void showInlineMessage(String text) {
        if (statusText != null) setStatus(text, false);
    }

    private String initials(String value) {
        String text = value == null ? "" : value.trim();
        if (text.isEmpty()) return "AH";
        if (text.length() == 1) return text.toUpperCase();
        return text.substring(0, Math.min(2, text.length())).toUpperCase();
    }

    private String shortTime(String iso) {
        if (iso == null || iso.length() < 16) return "";
        return iso.substring(5, 10) + " " + iso.substring(11, 16);
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            if ("chat".equals(currentScreen)) {
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                } else {
                    showHomeScreen(lastHomeState);
                }
                return true;
            }
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onDestroy() {
        if (webView != null) webView.destroy();
        executor.shutdownNow();
        super.onDestroy();
    }

    private int dp(int value) {
        float density = getResources().getDisplayMetrics().density;
        return Math.round(value * density);
    }

    private int topSystemInset() {
        return Build.VERSION.SDK_INT >= 35 ? systemBarDimension("status_bar_height") : 0;
    }

    private int bottomSystemInset() {
        return Build.VERSION.SDK_INT >= 35 ? systemBarDimension("navigation_bar_height") : 0;
    }

    private int systemBarDimension(String name) {
        int resourceId = getResources().getIdentifier(name, "dimen", "android");
        return resourceId > 0 ? getResources().getDimensionPixelSize(resourceId) : 0;
    }
}
