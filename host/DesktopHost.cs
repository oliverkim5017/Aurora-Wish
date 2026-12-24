using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace AuroraWish;

/// <summary>
/// Borderless, non-activating window hosting the wallpaper WebView2 page.
/// In this task it lives off-screen; desktop mounting is added next.
/// </summary>
internal sealed class DesktopHost : Form
{
    private readonly WebView2 _webView;
    public event Action<string>? MessageReceived;

    public DesktopHost()
    {
        Text = "Aurora Wish Wallpaper";
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        Location = new Point(-32000, -32000);
        Size = Screen.PrimaryScreen?.Bounds.Size ?? new Size(1920, 1080);
        BackColor = Color.FromArgb(3, 7, 20);
        ControlBox = false;
        MaximizeBox = false;
        MinimizeBox = false;

        _webView = new WebView2 { Dock = DockStyle.Fill };
        try { _webView.DefaultBackgroundColor = Color.FromArgb(3, 7, 20); } catch { /* older runtime */ }
        Controls.Add(_webView);
        CreateControl();
    }

    public IntPtr HostHandle => Handle;
    public bool Attached => false;
    public string ParentClass => "";

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= unchecked((int)(NativeMethods.WS_EX_TOOLWINDOW | NativeMethods.WS_EX_NOACTIVATE));
            return cp;
        }
    }

    public async Task InitializeAsync(CoreWebView2Environment env, string startUrl, Action<CoreWebView2> configureCore)
    {
        await _webView.EnsureCoreWebView2Async(env);
        if (_webView.CoreWebView2 == null) throw new InvalidOperationException("WebView2 did not initialize.");
        configureCore(_webView.CoreWebView2);
        _webView.CoreWebView2.WebMessageReceived += (_, e) =>
        {
            try { MessageReceived?.Invoke(e.WebMessageAsJson); } catch { /* logged upstream */ }
        };
        _webView.CoreWebView2.Navigate(startUrl);
    }

    public void SendJson(string json)
    {
        try
        {
            if (_webView.CoreWebView2 != null) _webView.CoreWebView2.PostWebMessageAsJson(json);
        }
        catch { /* page may be navigating or shutting down */ }
    }

    public void DisposeHost()
    {
        try
        {
            if (IsDisposed) return;
            try { _webView.Dispose(); } catch { /* ignore */ }
            Close();
            Dispose();
        }
        catch { /* best effort */ }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            try { _webView.Dispose(); } catch { /* ignore */ }
        }
        base.Dispose(disposing);
    }
}
