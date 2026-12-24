using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace AuroraWish;

/// <summary>Normal window showing the companion Preview &amp; Controls controller.</summary>
internal sealed class PreviewForm : Form
{
    private readonly WebView2 _webView;
    private Rectangle _preFullBounds;
    private FormBorderStyle _preFullBorder = FormBorderStyle.Sizable;
    private FormWindowState _preFullState = FormWindowState.Normal;

    public event Action<string>? MessageReceived;

    public PreviewForm()
    {
        Text = "Aurora Wish — Preview & Controls";
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(1280, 800);
        MinimumSize = new Size(920, 620);
        BackColor = Color.FromArgb(3, 7, 20);
        AutoScaleMode = AutoScaleMode.Dpi;

        _webView = new WebView2 { Dock = DockStyle.Fill };
        try { _webView.DefaultBackgroundColor = Color.FromArgb(3, 7, 20); } catch { /* older runtime */ }
        Controls.Add(_webView);
    }

    public IntPtr PreviewHandle => Handle;

    public async Task InitializeAsync(CoreWebView2Environment env, string startUrl, Action<CoreWebView2> configureCore)
    {
        await _webView.EnsureCoreWebView2Async(env);
        if (_webView.CoreWebView2 == null) throw new InvalidOperationException("WebView2 did not initialize.");
        configureCore(_webView.CoreWebView2);
        _webView.CoreWebView2.ContainsFullScreenElementChanged += (_, _) =>
        {
            try { ToggleFullScreen(_webView.CoreWebView2.ContainsFullScreenElement); } catch { /* ignore */ }
        };
        _webView.CoreWebView2.WebMessageReceived += (_, e) =>
        {
            try { MessageReceived?.Invoke(e.WebMessageAsJson); } catch { /* logged upstream */ }
        };
        _webView.CoreWebView2.Navigate(startUrl);
    }

    private void ToggleFullScreen(bool full)
    {
        if (full)
        {
            _preFullBounds = Bounds;
            _preFullBorder = FormBorderStyle;
            _preFullState = WindowState;
            FormBorderStyle = FormBorderStyle.None;
            WindowState = FormWindowState.Normal;
            Bounds = Screen.FromControl(this).Bounds;
        }
        else
        {
            WindowState = FormWindowState.Normal;
            FormBorderStyle = _preFullBorder;
            Bounds = _preFullBounds;
            WindowState = _preFullState;
        }
    }

    public void SendJson(string json)
    {
        try
        {
            if (_webView.CoreWebView2 != null) _webView.CoreWebView2.PostWebMessageAsJson(json);
        }
        catch { /* page may be navigating or shutting down */ }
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
