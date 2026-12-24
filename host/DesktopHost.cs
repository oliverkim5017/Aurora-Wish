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
    public bool Attached { get; private set; }
    public string ParentClass { get; private set; } = "";

    /// <summary>
    /// Reparent this window beneath the desktop icon layer so it renders as the
    /// wallpaper. Returns true only when the Win32 parent chain confirms it.
    /// </summary>
    public bool Attach()
    {
        if (Attached) return true;
        var progman = NativeMethods.FindWindow("Progman", null);
        if (progman == IntPtr.Zero) return false;
        NativeMethods.SendMessageTimeout(progman, 0x052C, new IntPtr(0xD), new IntPtr(0x1),
            NativeMethods.SMTO_NORMAL, 1000, out _);

        // Classic Windows 10: a top-level WorkerW hosts SHELLDLL_DefView (icons);
        // the next top-level WorkerW sibling is the empty wallpaper layer.
        var iconHost = IntPtr.Zero;
        var cur = NativeMethods.FindWindowEx(IntPtr.Zero, IntPtr.Zero, "WorkerW", null);
        while (cur != IntPtr.Zero)
        {
            if (NativeMethods.FindWindowEx(cur, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero)
            {
                iconHost = cur;
                break;
            }
            cur = NativeMethods.FindWindowEx(IntPtr.Zero, cur, "WorkerW", null);
        }

        IntPtr parent = IntPtr.Zero;
        IntPtr shellView = IntPtr.Zero;
        var raisedDesktop = false;
        if (iconHost != IntPtr.Zero)
        {
            parent = NativeMethods.FindWindowEx(IntPtr.Zero, iconHost, "WorkerW", null);
        }
        if (parent == IntPtr.Zero)
        {
            // Raised-desktop fallback: Progman owns the icon view; place the host
            // directly beneath SHELLDLL_DefView in Progman's child Z-order.
            shellView = NativeMethods.FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null);
            if (shellView != IntPtr.Zero)
            {
                parent = progman;
                raisedDesktop = true;
            }
        }
        if (parent == IntPtr.Zero) return false;

        var bounds = Screen.PrimaryScreen?.Bounds ?? new Rectangle(0, 0, 1920, 1080);
        var pt = new NativeMethods.POINT { X = bounds.Left, Y = bounds.Top };
        NativeMethods.MapWindowPoints(IntPtr.Zero, parent, ref pt, 1);

        var style = NativeMethods.GetWindowLongPtr(Handle, NativeMethods.GWL_STYLE).ToInt64();
        var newStyle = (style & ~NativeMethods.WS_POPUP) | NativeMethods.WS_CHILD | NativeMethods.WS_VISIBLE;
        NativeMethods.SetWindowLongPtr(Handle, NativeMethods.GWL_STYLE, new IntPtr(newStyle));

        NativeMethods.SetParent(Handle, parent);
        var insertAfter = raisedDesktop ? shellView : IntPtr.Zero;
        NativeMethods.SetWindowPos(Handle, insertAfter, pt.X, pt.Y, bounds.Width, bounds.Height,
            NativeMethods.SWP_NOACTIVATE | NativeMethods.SWP_FRAMECHANGED | NativeMethods.SWP_SHOWWINDOW);
        if (NativeMethods.GetParent(Handle) != parent) return false;

        Attached = true;
        ParentClass = NativeMethods.ClassName(parent);
        return true;
    }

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
            Attached = false;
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
