using System.Drawing.Drawing2D;
using System.Reflection;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;

namespace AuroraWish;

/// <summary>
/// Single-process owner of the wallpaper page, tray icon, companion preview,
/// canonical state, diagnostics, and (in the next task) desktop input relay.
/// </summary>
internal sealed class HostApplication : ApplicationContext
{
    private const string VirtualHost = "christmas.local";
    private const long MaxPhotoBytes = 30L * 1024 * 1024;
    private const int MaxPhotos = 60;
    private static readonly string[] CameraStatuses = { "starting", "active", "off", "unavailable" };
    private static readonly HashSet<string> PhotoExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp",
    };

    private sealed record PhotoInfo(string Id, string Name, string Url);

    private readonly object _ioLock = new();
    private readonly string _dataDir;
    private readonly string _webRoot;
    private readonly string _logsDir;
    private readonly string _statusPath;
    private readonly string _logPath;
    private readonly string _wallpaperUdf;
    private readonly string _previewUdf;
    private readonly string _photosDir;
    private readonly EventWaitHandle _showPreviewEvent;
    private readonly EventWaitHandle _stopEvent;
    private readonly bool _openPreviewOnStart;
    private readonly bool _autostart;

    private readonly System.Windows.Forms.Timer _startTimer = new() { Interval = 20 };
    private readonly System.Windows.Forms.Timer _pumpTimer = new() { Interval = 80 };
    private readonly System.Windows.Forms.Timer _statusTimer = new() { Interval = 500 };

    private DesktopHost? _desktop;
    private PreviewForm? _preview;
    private InputRelay? _relay;
    private CoreWebView2Environment? _wallpaperEnv;
    private CoreWebView2Environment? _previewEnv;
    private NotifyIcon? _tray;
    private ContextMenuStrip? _menu;
    private ToolStripMenuItem? _cameraItem;
    private ToolStripMenuItem? _soundItem;
    private ToolStripMenuItem? _autostartItem;
    private Icon? _trayIcon;

    private bool _shuttingDown;
    private bool _wallpaperReady;
    private bool _previewReady;
    private bool _previewOpen;
    private bool _previewRequested;
    private bool _openingPreview;
    private bool _attachFailureShown;
    private string? _engineError;
    private bool _attached;
    private string _parentClass = "";
    private bool _cameraEnabled = true;
    private bool _soundEnabled;
    private bool _explicitCameraRequest;
    private string _cameraStatus = "off";
    private string? _cameraReason;
    private int _formation;
    private long _pointerEvents;
    private long _transforms;
    private bool _pointerOnDesktop;
    private string _lastInputEvent = "";
    private List<PhotoInfo> _photos = new();
    private bool _photoDialogOpen;

    public int ExitCode { get; private set; }

    public HostApplication(EventWaitHandle showPreviewEvent, EventWaitHandle stopEvent, bool openPreviewOnStart, bool autostart)
    {
        _showPreviewEvent = showPreviewEvent;
        _stopEvent = stopEvent;
        _openPreviewOnStart = openPreviewOnStart;
        _autostart = autostart;

        var dataRootOverride = Environment.GetEnvironmentVariable("AURORA_WISH_DATA_DIR");
        _dataDir = string.IsNullOrWhiteSpace(dataRootOverride)
            ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AuroraWish")
            : dataRootOverride;
        _webRoot = Path.Combine(_dataDir, "web", BuildId());
        _logsDir = Path.Combine(_dataDir, "logs");
        _statusPath = Path.Combine(_dataDir, "status.json");
        _logPath = Path.Combine(_logsDir, "host.log");
        _wallpaperUdf = Path.Combine(_dataDir, "webview2", "wallpaper");
        _previewUdf = Path.Combine(_dataDir, "webview2", "preview");
        _photosDir = Path.Combine(_dataDir, "photos");
        Directory.CreateDirectory(_dataDir);
        Directory.CreateDirectory(_logsDir);
        Directory.CreateDirectory(_wallpaperUdf);
        Directory.CreateDirectory(_previewUdf);
        Directory.CreateDirectory(_photosDir);
        ExtractWebAssets();
        LoadPhotos();

        _startTimer.Tick += OnStartTimer;
        _pumpTimer.Tick += OnPumpTick;
        _statusTimer.Tick += OnStatusTimer;
        _startTimer.Start();
        _pumpTimer.Start();
        _statusTimer.Start();
    }

    private static string BuildId() => Assembly.GetExecutingAssembly().ManifestModule.ModuleVersionId.ToString("N");

    private void ExtractWebAssets()
    {
        var marker = Path.Combine(_webRoot, ".extracted");
        if (File.Exists(marker)) return;

        var root = Path.GetFullPath(_webRoot);
        var prefix = root.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        Directory.CreateDirectory(root);
        var assembly = Assembly.GetExecutingAssembly();
        foreach (var name in assembly.GetManifestResourceNames())
        {
            var normalized = name.Replace('\\', '/');
            if (!normalized.StartsWith("web/", StringComparison.Ordinal)) continue;
            var relative = normalized.Substring("web/".Length);
            if (relative.Length == 0) continue;
            var destination = Path.GetFullPath(Path.Combine(root, relative));
            if (!destination.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException($"Embedded web asset '{name}' resolves outside {root}.");
            var parent = Path.GetDirectoryName(destination);
            if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);
            using var source = assembly.GetManifestResourceStream(name)
                ?? throw new InvalidOperationException($"Embedded web asset '{name}' is missing.");
            using var target = File.Create(destination);
            source.CopyTo(target);
        }
        File.WriteAllText(marker, BuildId());

        try
        {
            foreach (var dir in Directory.GetDirectories(Path.Combine(_dataDir, "web")))
            {
                if (string.Equals(Path.GetFileName(dir), Path.GetFileName(root), StringComparison.OrdinalIgnoreCase)) continue;
                try { Directory.Delete(dir, true); } catch { /* best effort: a newer build folder may still be in use */ }
            }
        }
        catch { /* best effort cleanup of older extracted builds */ }
    }

    private async void OnStartTimer(object? sender, EventArgs e)
    {
        _startTimer.Stop();
        try
        {
            await InitializeAsync();
        }
        catch (Exception ex)
        {
            Log("Startup failed: " + ex);
            ExitCode = 1;
            try
            {
                MessageBox.Show(
                    "Aurora Wish couldn't start.\n\n" + ex.Message +
                    "\n\nAurora Wish needs the Microsoft Edge WebView2 Runtime (installed on most Windows 10 and 11 PCs).",
                    "Aurora Wish", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
            catch { /* ignore */ }
            Shutdown();
        }
    }

    private async Task InitializeAsync()
    {
        Log($"Starting host pid={Environment.ProcessId} openPreview={_openPreviewOnStart} autostart={_autostart}");
        _tray = CreateTray();
        UpdateTrayChecks();

        _relay = new InputRelay();
        _relay.Input += OnRelayInput;

        _desktop = new DesktopHost();
        _desktop.MessageReceived += OnWallpaperMessage;
        _desktop.Show();

        _wallpaperEnv = await CreateEnvironmentAsync(_wallpaperUdf, "AURORA_WEBVIEW_DEBUG_PORT");
        await _desktop.InitializeAsync(_wallpaperEnv, $"https://{VirtualHost}/index.html?mode=wallpaper", ConfigureCore);
        if (_openPreviewOnStart) _previewRequested = true;
        Log("Wallpaper WebView initialized; waiting for page ready");
        if (!_autostart) ShowBalloon("Aurora Wish", "Aurora Wish is alive — click the tray icon for Preview & Controls.");
        WriteStatus();
    }

    private static Task<CoreWebView2Environment> CreateEnvironmentAsync(string userDataFolder, string debugPortEnvName)
    {
        var browserArgs = "--autoplay-policy=no-user-gesture-required --no-first-run --disable-features=msWebOOUI,msPdfOOUI";
        // Opt-in loopback DevTools port used only by the host-level relay test.
        var rawPort = Environment.GetEnvironmentVariable(debugPortEnvName);
        if (int.TryParse(rawPort, out var debugPort) && debugPort > 0 && debugPort <= 65535)
            browserArgs += $" --remote-debugging-port={debugPort} --remote-allow-origins=*";
        var options = new CoreWebView2EnvironmentOptions
        {
            AdditionalBrowserArguments = browserArgs,
        };
        return CoreWebView2Environment.CreateAsync(null, userDataFolder, options);
    }

    private void ConfigureCore(CoreWebView2 core)
    {
        core.SetVirtualHostNameToFolderMapping(VirtualHost, _webRoot, CoreWebView2HostResourceAccessKind.DenyCors);
        core.SetVirtualHostNameToFolderMapping("photos.local", _photosDir, CoreWebView2HostResourceAccessKind.DenyCors);
        var s = core.Settings;
        s.AreDefaultContextMenusEnabled = false;
        s.AreDevToolsEnabled = false;
        s.IsZoomControlEnabled = false;
        s.AreBrowserAcceleratorKeysEnabled = false;
        s.IsStatusBarEnabled = false;
        s.IsSwipeNavigationEnabled = false;
        s.IsWebMessageEnabled = true;

        core.NewWindowRequested += (_, e) => { e.Handled = true; };
        core.DownloadStarting += (_, e) => { e.Cancel = true; };
        core.NavigationStarting += (_, e) =>
        {
            if (!e.Uri.StartsWith($"https://{VirtualHost}/", StringComparison.OrdinalIgnoreCase)) e.Cancel = true;
        };
        core.PermissionRequested += (_, e) =>
        {
            var local = e.Uri != null && e.Uri.StartsWith($"https://{VirtualHost}/", StringComparison.OrdinalIgnoreCase);
            if (local && e.PermissionKind == CoreWebView2PermissionKind.Camera)
            {
                e.State = CoreWebView2PermissionState.Allow;
                e.Handled = true;
            }
            else
            {
                e.State = CoreWebView2PermissionState.Deny;
                e.Handled = true;
            }
        };
    }

    // ----------------------------------------------------------------- tray
    private NotifyIcon CreateTray()
    {
        var menu = new ContextMenuStrip { ShowImageMargin = false, ShowCheckMargin = true };
        var openItem = new ToolStripMenuItem("Open preview && controls");
        openItem.Click += (_, _) => { if (_preview != null) FocusPreview(); else { _previewRequested = true; if (_wallpaperReady) OpenPreview(); } };
        var nextItem = new ToolStripMenuItem("Next sculpture");
        nextItem.Click += (_, _) => SendWallpaper("{\"type\":\"transform\"}");
        var addPhotosItem = new ToolStripMenuItem("Add photos...");
        addPhotosItem.Click += (_, _) => AddPhotosFromDialog();
        _cameraItem = new ToolStripMenuItem("Hand gestures (camera)");
        _cameraItem.Click += (_, _) => RouteCamera(!_cameraEnabled, true);
        _soundItem = new ToolStripMenuItem("Sound");
        _soundItem.Click += (_, _) => RouteSound(!_soundEnabled);
        _autostartItem = new ToolStripMenuItem("Start with Windows");
        _autostartItem.Click += (_, _) => SetAutostart(!IsAutostartEnabled());
        var exitItem = new ToolStripMenuItem("Exit");
        exitItem.Click += (_, _) => Shutdown();
        menu.Items.AddRange(new ToolStripItem[]
        {
            openItem, nextItem, addPhotosItem, new ToolStripSeparator(), _cameraItem, _soundItem, _autostartItem, new ToolStripSeparator(), exitItem,
        });
        _menu = menu;

        using var bmp = new Bitmap(32, 32);
        using (var g = Graphics.FromImage(bmp))
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Color.Transparent);
            using var bg = new SolidBrush(Color.FromArgb(7, 18, 44));
            g.FillEllipse(bg, 1, 1, 30, 30);
            using var ring = new Pen(Color.FromArgb(120, 170, 255), 1.4f);
            g.DrawEllipse(ring, 2, 2, 28, 28);
            using var gold = new SolidBrush(Color.FromArgb(255, 220, 150));
            g.FillPolygon(gold, new[]
            {
                new PointF(16, 5), new PointF(19, 12.5f), new PointF(27, 16), new PointF(19, 19.5f),
                new PointF(16, 27), new PointF(13, 19.5f), new PointF(9, 16), new PointF(13, 12.5f),
            });
            using var dot = new SolidBrush(Color.FromArgb(150, 220, 255));
            g.FillEllipse(dot, 23, 22, 3.2f, 3.2f);
        }
        var hIcon = bmp.GetHicon();
        using (var temp = Icon.FromHandle(hIcon))
        {
            _trayIcon = (Icon)temp.Clone();
        }
        NativeMethods.DestroyIcon(hIcon);

        var tray = new NotifyIcon
        {
            Icon = _trayIcon,
            Text = "Aurora Wish",
            ContextMenuStrip = menu,
            Visible = true,
        };
        tray.MouseClick += (_, e) =>
        {
            if (e.Button != MouseButtons.Left) return;
            if (_preview != null) FocusPreview();
            else { _previewRequested = true; if (_wallpaperReady) OpenPreview(); }
        };
        return tray;
    }

    private void UpdateTrayChecks()
    {
        if (_cameraItem != null) _cameraItem.Checked = _cameraEnabled;
        if (_soundItem != null) _soundItem.Checked = _soundEnabled;
        if (_autostartItem != null) _autostartItem.Checked = IsAutostartEnabled();
    }

    private void ShowBalloon(string title, string text)
    {
        if (_shuttingDown || _tray == null) return;
        try { _tray.ShowBalloonTip(3500, title, text, ToolTipIcon.Info); } catch { /* ignore */ }
    }

    // ------------------------------------------------------------- autostart
    private const string RunKeyPath = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string RunValueName = "AuroraWish";

    private static string AutostartCommand()
    {
        var exe = Environment.ProcessPath ?? Application.ExecutablePath;
        return $"\"{exe}\" --autostart";
    }

    private static bool IsAutostartEnabled()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(RunKeyPath, false);
            var stored = key?.GetValue(RunValueName) as string;
            return string.Equals(stored?.Trim(), AutostartCommand(), StringComparison.OrdinalIgnoreCase);
        }
        catch { return false; }
    }

    private void SetAutostart(bool enabled)
    {
        try
        {
            using var key = Registry.CurrentUser.CreateSubKey(RunKeyPath);
            if (enabled) key.SetValue(RunValueName, AutostartCommand(), RegistryValueKind.String);
            else key.DeleteValue(RunValueName, false);
        }
        catch (Exception ex) { Log("Autostart update failed: " + ex.Message); }
        UpdateTrayChecks();
        WriteStatus();
        var active = IsAutostartEnabled();
        ShowBalloon("Aurora Wish", active ? "Aurora Wish will start with Windows." : "Aurora Wish won't start with Windows.");
    }

    private void DisposeTray()
    {
        try { if (_tray != null) { _tray.Visible = false; _tray.Dispose(); } } catch { /* ignore */ }
        _tray = null;
        try { _menu?.Dispose(); } catch { /* ignore */ }
        _menu = null;
        try { _trayIcon?.Dispose(); } catch { /* ignore */ }
        _trayIcon = null;
    }

    // ------------------------------------------------------------- lifecycle
    private void OnPumpTick(object? sender, EventArgs e)
    {
        if (_shuttingDown) return;
        if (_stopEvent.WaitOne(0))
        {
            Log("Stop signal received");
            Shutdown();
            return;
        }
        if (_showPreviewEvent.WaitOne(0))
        {
            if (_preview != null) FocusPreview();
            else { _previewRequested = true; if (_wallpaperReady) OpenPreview(); }
        }
    }

    private async void OpenPreview()
    {
        if (_shuttingDown) return;
        if (_preview != null) { FocusPreview(); return; }
        if (_openingPreview || !_wallpaperReady) { _previewRequested = true; return; }
        _openingPreview = true;
        _previewRequested = false;
        PreviewForm? form = null;
        try
        {
            if (_previewEnv == null) _previewEnv = await CreateEnvironmentAsync(_previewUdf, "AURORA_WEBVIEW_PREVIEW_DEBUG_PORT");
            if (_shuttingDown) return;
            form = new PreviewForm();
            _preview = form;
            _previewReady = false;
            _previewOpen = true;
            form.MessageReceived += OnPreviewMessage;
            form.FormClosed += OnPreviewClosed;
            form.Show();
            Log("Preview window opened");
            WriteStatus();
            await form.InitializeAsync(_previewEnv, $"https://{VirtualHost}/index.html?mode=preview", ConfigureCore);
            if (ReferenceEquals(_preview, form)) WriteStatus();
        }
        catch (Exception ex)
        {
            Log("Preview failed: " + ex);
            if (form != null && ReferenceEquals(_preview, form))
            {
                CleanupPreview(false);
                if (!_shuttingDown)
                {
                    try
                    {
                        MessageBox.Show("Preview & Controls couldn't open.\n\n" + ex.Message, "Aurora Wish",
                            MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    }
                    catch { /* ignore */ }
                }
            }
        }
        finally
        {
            _openingPreview = false;
            if (!_shuttingDown)
            {
                if (_previewRequested && _wallpaperReady && _preview == null) OpenPreview();
                else if (_previewRequested && _preview != null) { _previewRequested = false; FocusPreview(); }
            }
        }
    }

    private void FocusPreview()
    {
        if (_preview == null) return;
        try
        {
            if (_preview.WindowState == FormWindowState.Minimized) _preview.WindowState = FormWindowState.Normal;
            _preview.Show();
            _preview.Activate();
            _preview.BringToFront();
        }
        catch { /* ignore */ }
    }

    private void OnPreviewClosed(object? sender, FormClosedEventArgs e)
    {
        if (sender is PreviewForm form && ReferenceEquals(_preview, form))
        {
            Log("Preview window closed");
            CleanupPreview(!_shuttingDown);
        }
    }

    private void CleanupPreview(bool notifyWallpaper)
    {
        var form = _preview;
        _preview = null;
        _previewReady = false;
        _previewOpen = false;
        if (form != null)
        {
            try { form.MessageReceived -= OnPreviewMessage; } catch { /* ignore */ }
            try { form.FormClosed -= OnPreviewClosed; } catch { /* ignore */ }
            try { if (!form.IsDisposed) form.Dispose(); } catch { /* ignore */ }
        }
        if (!_shuttingDown)
        {
            if (notifyWallpaper) SendWallpaper("{\"type\":\"setPreviewOpen\",\"open\":false}");
            PushState();
            WriteStatus();
        }
    }

    private void Shutdown()
    {
        if (_shuttingDown) return;
        _shuttingDown = true;
        Log("Shutting down");
        StopTimers();
        DisposeRelay();
        CleanupPreview(false);
        try { _desktop?.DisposeHost(); } catch { /* ignore */ }
        _desktop = null;
        DisposeTray();
        try { ExitThread(); } catch { /* ignore */ }
    }

    private void StopTimers()
    {
        try { _startTimer.Stop(); _startTimer.Dispose(); } catch { /* ignore */ }
        try { _pumpTimer.Stop(); _pumpTimer.Dispose(); } catch { /* ignore */ }
        try { _statusTimer.Stop(); _statusTimer.Dispose(); } catch { /* ignore */ }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _shuttingDown = true;
            StopTimers();
            DisposeRelay();
            CleanupPreview(false);
            try { _desktop?.DisposeHost(); } catch { /* ignore */ }
            _desktop = null;
            DisposeTray();
        }
        base.Dispose(disposing);
    }

    // -------------------------------------------------------- wallpaper page
    private void DisposeRelay()
    {
        var relay = _relay;
        _relay = null;
        if (relay == null) return;
        try
        {
            relay.Input -= OnRelayInput;
            relay.Enabled = false;
            relay.Dispose();
        }
        catch { /* ignore */ }
    }

    private void OnStatusTimer(object? sender, EventArgs e)
    {
        if (_shuttingDown) return;
        if (_relay != null) _pointerOnDesktop = _relay.IsOnDesktop;
        WriteStatus();
    }

    private void OnRelayInput(InputEvent ev)
    {
        if (_shuttingDown || !_wallpaperReady) return;
        switch (ev.Type)
        {
            case "pointer":
                _pointerEvents++;
                _lastInputEvent = "pointer";
                SendWallpaper(JsonSerializer.Serialize(new { type = "pointer", x = ev.X, y = ev.Y }));
                break;
            case "pointerDown":
                _pointerEvents++;
                _lastInputEvent = "pointerDown";
                SendWallpaper("{\"type\":\"pointerDown\"}");
                break;
            case "pointerUp":
                _pointerEvents++;
                _lastInputEvent = "pointerUp";
                SendWallpaper("{\"type\":\"pointerUp\"}");
                break;
            case "pointerLeave":
                _pointerEvents++;
                _lastInputEvent = "pointerLeave";
                SendWallpaper("{\"type\":\"pointerLeave\"}");
                break;
            case "transform":
                _transforms++;
                _lastInputEvent = "transform";
                SendWallpaper("{\"type\":\"transform\"}");
                break;
        }
    }

    private void OnWallpaperReady()
    {
        _wallpaperReady = true;
        _engineError = null;
        Log("Wallpaper page ready");
        if (_desktop != null && !_attached)
        {
            try
            {
                _attached = _desktop.Attach();
                _parentClass = _desktop.ParentClass;
            }
            catch (Exception ex)
            {
                Log("Desktop attach threw: " + ex.Message);
                _attached = false;
                _parentClass = "";
            }
            Log($"Desktop attach attached={_attached} parent={_parentClass}");
            if (_relay != null) _relay.Enabled = _attached;
            if (!_attached && !_attachFailureShown)
            {
                _attachFailureShown = true;
                try
                {
                    MessageBox.Show(
                        "Aurora Wish couldn't attach behind the desktop icons, so the wallpaper may not be visible.\n\n" +
                        "Preview & Controls is still available from the tray icon. You can exit from the tray.",
                        "Aurora Wish", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                }
                catch { /* ignore */ }
            }
        }
        SendWallpaper("{\"type\":\"setCamera\",\"enabled\":" + (_cameraEnabled ? "true" : "false") + "}");
        SendWallpaper("{\"type\":\"setSound\",\"enabled\":" + (_soundEnabled ? "true" : "false") + "}");
        if (_formation != 0) SendWallpaper("{\"type\":\"setFormation\",\"index\":" + _formation + "}");
        if (_preview != null && _previewReady)
        {
            SendWallpaper("{\"type\":\"setPreviewOpen\",\"open\":true}");
            PushState();
        }
        SendPhotos();
        WriteStatus();
        if (_previewRequested && _preview == null) OpenPreview();
        else if (_preview != null && _previewReady) PushState();
    }

    private void OnWallpaperMessage(string json)
    {
        if (_shuttingDown) return;
        try
        {
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return;
            var type = root.TryGetProperty("type", out var tp) && tp.ValueKind == JsonValueKind.String ? tp.GetString() : null;
            switch (type)
            {
                case "ready":
                    OnWallpaperReady();
                    break;
                case "formationChanged":
                    if (root.TryGetProperty("index", out var ip) && ip.ValueKind == JsonValueKind.Number &&
                        ip.TryGetInt32(out var idx) && idx >= 0 && idx < 4)
                    {
                        _formation = idx;
                        Log("Formation -> " + idx);
                        PushState();
                        WriteStatus();
                    }
                    break;
                case "cameraStatus":
                {
                    var status = root.TryGetProperty("status", out var sp) && sp.ValueKind == JsonValueKind.String ? sp.GetString() : "off";
                    var reason = root.TryGetProperty("reason", out var rp) && rp.ValueKind == JsonValueKind.String ? rp.GetString() : null;
                    if (status == null || Array.IndexOf(CameraStatuses, status) < 0) status = "unavailable";
                    _cameraStatus = status;
                    _cameraReason = reason;
                    _cameraEnabled = status is "starting" or "active";
                    if (status == "unavailable")
                    {
                        if (_explicitCameraRequest)
                        {
                            _explicitCameraRequest = false;
                            ShowBalloon("Hand gestures unavailable", reason ?? "No camera found on this PC.");
                        }
                    }
                    else if (status == "active")
                    {
                        _explicitCameraRequest = false;
                    }
                    Log("Camera " + status + (string.IsNullOrEmpty(reason) ? "" : " (" + reason + ")"));
                    UpdateTrayChecks();
                    PushState();
                    WriteStatus();
                    break;
                }
                case "audioStatus":
                {
                    var enabled = root.TryGetProperty("enabled", out var ap) && ap.ValueKind == JsonValueKind.True;
                    _soundEnabled = enabled;
                    Log("Audio enabled=" + enabled);
                    UpdateTrayChecks();
                    PushState();
                    WriteStatus();
                    break;
                }
                case "handFrame":
                {
                    if (_preview == null || !_previewReady || !_previewOpen) break;
                    if (!root.TryGetProperty("points", out var pts) || pts.ValueKind != JsonValueKind.Array) break;
                    var len = pts.GetArrayLength();
                    if (len != 0 && len != 42) break;
                    var clean = new double[len];
                    var valid = true;
                    var pIndex = 0;
                    foreach (var v in pts.EnumerateArray())
                    {
                        if (v.ValueKind != JsonValueKind.Number || !v.TryGetDouble(out var d) || double.IsNaN(d) || double.IsInfinity(d))
                        {
                            valid = false;
                            break;
                        }
                        clean[pIndex++] = d;
                    }
                    if (!valid) break;
                    var label = root.TryGetProperty("label", out var lp) && lp.ValueKind == JsonValueKind.String ? (lp.GetString() ?? "None") : "None";
                    if (label.Length > 40) label = label.Substring(0, 40);
                    var score = 0.0;
                    if (root.TryGetProperty("score", out var scp) && scp.ValueKind == JsonValueKind.Number) scp.TryGetDouble(out score);
                    if (double.IsNaN(score) || double.IsInfinity(score)) score = 0;
                    score = Math.Clamp(score, 0.0, 1.0);
                    _preview.SendJson(JsonSerializer.Serialize(new { type = "handFrame", points = clean, label, score }));
                    break;
                }
                case "engineFailed":
                {
                    var reason = root.TryGetProperty("reason", out var rp) && rp.ValueKind == JsonValueKind.String ? (rp.GetString() ?? "WebGL unavailable") : "WebGL unavailable";
                    OnWallpaperEngineFailed(reason);
                    break;
                }
                default:
                    break;
            }
        }
        catch (Exception ex)
        {
            Log("Bad wallpaper message: " + ex.Message);
        }
    }

    private void OnWallpaperEngineFailed(string reason)
    {
        _engineError = reason;
        Log("Wallpaper engine failed: " + reason);
        // Make the fallback card visible in the desktop layer and explain why.
        if (_desktop != null && !_attached)
        {
            try
            {
                _attached = _desktop.Attach();
                _parentClass = _desktop.ParentClass;
            }
            catch (Exception ex)
            {
                Log("Failure-path attach threw: " + ex.Message);
            }
        }
        _wallpaperReady = true;
        if (_relay != null) _relay.Enabled = false;
        WriteStatus();
        try
        {
            MessageBox.Show(
                "Aurora Wish couldn't start its graphics engine, so the wallpaper is showing a fallback card.\n\n" +
                reason + "\n\nWebGL 2 may be disabled or blocked by the graphics driver. Preview & Controls is still available from the tray, and you can exit from the tray.",
                "Aurora Wish", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
        catch { /* ignore */ }
        if (_previewRequested && _preview == null) OpenPreview();
    }

    private void SendWallpaper(string json)
    {
        if (!_wallpaperReady || _desktop == null) return;
        _desktop.SendJson(json);
    }

    private void RouteCamera(bool enabled, bool explicitRequest)
    {
        if (enabled)
        {
            if (explicitRequest) _explicitCameraRequest = true;
            _cameraEnabled = true;
            if (_cameraStatus != "active")
            {
                // Optimistic state must not look like a failed attempt to Preview.
                _cameraStatus = "starting";
                _cameraReason = null;
            }
        }
        else
        {
            _explicitCameraRequest = false;
            _cameraEnabled = false;
        }
        UpdateTrayChecks();
        PushState();
        WriteStatus();
        SendWallpaper("{\"type\":\"setCamera\",\"enabled\":" + (enabled ? "true" : "false") + "}");
    }

    private void RouteSound(bool enabled)
    {
        _soundEnabled = enabled;
        UpdateTrayChecks();
        PushState();
        WriteStatus();
        SendWallpaper("{\"type\":\"setSound\",\"enabled\":" + (enabled ? "true" : "false") + "}");
    }

    // ----------------------------------------------------------- preview page
    private void OnPreviewMessage(string json)
    {
        if (_shuttingDown) return;
        try
        {
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return;
            var type = root.TryGetProperty("type", out var tp) && tp.ValueKind == JsonValueKind.String ? tp.GetString() : null;
            if (type == "previewReady")
            {
                if (_preview == null) return;
                _previewReady = true;
                Log("Preview page ready");
                SendWallpaper("{\"type\":\"setPreviewOpen\",\"open\":true}");
                PushState();
                SendPhotos();
                WriteStatus();
                return;
            }
            if (type == "engineFailed")
            {
                var reason = root.TryGetProperty("reason", out var rp) && rp.ValueKind == JsonValueKind.String ? (rp.GetString() ?? "WebGL unavailable") : "WebGL unavailable";
                _engineError = reason;
                Log("Preview engine failed: " + reason);
                WriteStatus();
                return;
            }
            if (type != "command") return;
            var action = root.TryGetProperty("action", out var ap) && ap.ValueKind == JsonValueKind.String ? ap.GetString() : null;
            switch (action)
            {
                case "setFormation":
                    if (root.TryGetProperty("index", out var ip) && ip.ValueKind == JsonValueKind.Number &&
                        ip.TryGetInt32(out var idx) && idx >= 0 && idx < 4)
                        SendWallpaper("{\"type\":\"setFormation\",\"index\":" + idx + "}");
                    break;
                case "next":
                    SendWallpaper("{\"type\":\"transform\"}");
                    break;
                case "setCamera":
                    if (root.TryGetProperty("enabled", out var ep) && ep.ValueKind is JsonValueKind.True or JsonValueKind.False)
                        RouteCamera(ep.GetBoolean(), true);
                    break;
                case "setSound":
                    if (root.TryGetProperty("enabled", out var sp) && sp.ValueKind is JsonValueKind.True or JsonValueKind.False)
                        RouteSound(sp.GetBoolean());
                    break;
                case "gust":
                    SendWallpaper("{\"type\":\"gust\"}");
                    break;
                case "glow":
                    if (root.TryGetProperty("on", out var gp) && gp.ValueKind is JsonValueKind.True or JsonValueKind.False)
                        SendWallpaper("{\"type\":\"glow\",\"on\":" + (gp.GetBoolean() ? "true" : "false") + "}");
                    break;
                case "addPhotos":
                    AddPhotosFromDialog();
                    break;
                default:
                    break;
            }
        }
        catch (Exception ex)
        {
            Log("Bad preview message: " + ex.Message);
        }
    }

    private string BuildHostStateJson()
    {
        var state = new
        {
            type = "hostState",
            formation = _formation,
            cameraStatus = _cameraStatus,
            cameraReason = _cameraReason,
            cameraEnabled = _cameraEnabled,
            soundEnabled = _soundEnabled,
            previewOpen = _previewOpen,
            connected = true,
        };
        return JsonSerializer.Serialize(state);
    }

    private void PushState()
    {
        if (_shuttingDown) return;
        if (_preview != null && _previewReady) _preview.SendJson(BuildHostStateJson());
    }

    // ---------------------------------------------------------------- photos
    private void LoadPhotos()
    {
        try
        {
            var loaded = Directory.EnumerateFiles(_photosDir)
                .Where(f => PhotoExtensions.Contains(Path.GetExtension(f)))
                .OrderBy(f => File.GetCreationTimeUtc(f))
                .ThenBy(f => Path.GetFileName(f), StringComparer.OrdinalIgnoreCase)
                .Select(f =>
                {
                    var fileName = Path.GetFileName(f) ?? "";
                    return new PhotoInfo(fileName, Path.GetFileNameWithoutExtension(fileName) ?? "", "https://photos.local/" + Uri.EscapeDataString(fileName));
                })
                .ToList();
            _photos = loaded;
        }
        catch (Exception ex)
        {
            Log("Could not list photos: " + ex.Message);
        }
    }

    private string PhotosJson() => JsonSerializer.Serialize(new
    {
        type = "photos",
        photos = _photos.Select(p => new { id = p.Id, name = p.Name, url = p.Url }),
    });

    private void SendPhotos()
    {
        var json = PhotosJson();
        SendWallpaper(json);
        if (_preview != null && _previewReady) _preview.SendJson(json);
    }

    private void AddPhotosFromDialog()
    {
        if (_photoDialogOpen) return;
        _photoDialogOpen = true;
        try
        {
            using var dialog = new OpenFileDialog
            {
                Filter = "Images|*.jpg;*.jpeg;*.png;*.webp;*.gif;*.bmp",
                Title = "Add photos to Aurora Wish",
                Multiselect = true,
            };
            var added = 0;
            var skipped = 0;
            if (dialog.ShowDialog() == DialogResult.OK)
            {
                foreach (var source in dialog.FileNames)
                {
                    var sourceName = Path.GetFileName(source) ?? "";
                    try
                    {
                        if (!PhotoExtensions.Contains(Path.GetExtension(source)))
                        {
                            skipped++;
                            Log("Skipped photo (unsupported type): " + sourceName);
                            continue;
                        }
                        var info = new FileInfo(source);
                        if (!info.Exists)
                        {
                            skipped++;
                            Log("Skipped photo (missing): " + sourceName);
                            continue;
                        }
                        if (info.Length > MaxPhotoBytes)
                        {
                            skipped++;
                            Log("Skipped photo (larger than 30 MB): " + sourceName);
                            continue;
                        }
                        if (_photos.Count + added >= MaxPhotos)
                        {
                            skipped++;
                            Log("Skipped photo (60-photo limit reached): " + sourceName);
                            continue;
                        }
                        File.Copy(source, UniquePhotoPath(sourceName), overwrite: false);
                        added++;
                    }
                    catch (Exception ex)
                    {
                        skipped++;
                        Log($"Could not add photo '{sourceName}': {ex.Message}");
                    }
                }
            }
            LoadPhotos();
            SendPhotos();
            WriteStatus();
            if (added > 0 || skipped > 0)
            {
                var message = PhotoNoticeMessage(added, skipped);
                if (_preview != null && _previewReady)
                    _preview.SendJson(JsonSerializer.Serialize(new { type = "photoNotice", message }));
                else if (skipped > 0)
                    ShowBalloon("Aurora Wish", message);
            }
        }
        finally
        {
            _photoDialogOpen = false;
        }
    }

    private string UniquePhotoPath(string sourceName)
    {
        var baseName = Path.GetFileNameWithoutExtension(sourceName) ?? "";
        var invalid = Path.GetInvalidFileNameChars();
        var safeName = new string(baseName.Select(c => invalid.Contains(c) ? '_' : c).ToArray()).Trim().TrimEnd('.', ' ');
        if (safeName.Length == 0) safeName = "photo";
        var extension = Path.GetExtension(sourceName);
        for (var n = 1; ; n++)
        {
            var candidate = n == 1 ? safeName + extension : $"{safeName}-{n}{extension}";
            var path = Path.Combine(_photosDir, candidate);
            if (!File.Exists(path)) return path;
        }
    }

    private static string PhotoNoticeMessage(int added, int skipped)
    {
        var message = added > 0
            ? (added == 1 ? "Added 1 photo." : $"Added {added} photos.")
            : "No photos added.";
        if (skipped > 0)
            message += skipped == 1 ? " 1 file was skipped." : $" {skipped} files were skipped.";
        return message;
    }

    // ------------------------------------------------------------- diagnostics
    private void Log(string message)
    {
        try
        {
            lock (_ioLock)
            {
                File.AppendAllText(_logPath, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss.fff} {message}{Environment.NewLine}");
            }
        }
        catch { /* diagnostics must never crash the gift */ }
    }

    private void WriteStatus()
    {
        try
        {
            long hostHwnd = 0, previewHwnd = 0;
            try { if (_desktop != null && !_desktop.IsDisposed) hostHwnd = _desktop.HostHandle.ToInt64(); } catch { /* ignore */ }
            try { if (_previewOpen && _preview != null && !_preview.IsDisposed) previewHwnd = _preview.PreviewHandle.ToInt64(); } catch { /* ignore */ }
            var status = new
            {
                pid = Environment.ProcessId,
                attached = _attached,
                parentClass = _parentClass,
                pointerEvents = _pointerEvents,
                transforms = _transforms,
                pointerOnDesktop = _pointerOnDesktop,
                lastInputEvent = _lastInputEvent,
                formation = _formation,
                photoCount = _photos.Count,
                camera = _cameraStatus,
                cameraReason = _cameraReason,
                sound = _soundEnabled,
                autostart = IsAutostartEnabled(),
                previewOpen = _previewOpen,
                previewReady = _previewOpen && _previewReady,
                engineError = _engineError,
                hostHwnd,
                previewHwnd,
                wallpaperReady = _wallpaperReady,
            };
            var json = JsonSerializer.Serialize(status);
            lock (_ioLock)
            {
                var tmp = _statusPath + ".tmp";
                File.WriteAllText(tmp, json);
                File.Move(tmp, _statusPath, true);
            }
        }
        catch { /* diagnostics must never crash the gift */ }
    }
}
