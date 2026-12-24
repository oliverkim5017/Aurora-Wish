namespace AuroraWish;

internal readonly record struct InputEvent(string Type, double X, double Y);

/// <summary>
/// Polls the cursor and mouse buttons while the cursor is over the desktop
/// surface (Progman/WorkerW). Never installs hooks and never blocks input.
/// </summary>
internal sealed class InputRelay : IDisposable
{
    private const int LeftDownFlag = 0x0002;
    private const int LeftUpFlag = 0x0004;

    private readonly System.Windows.Forms.Timer _timer = new() { Interval = 16 };
    private readonly Rectangle _primary;
    private bool _enabled;
    private bool _wasOnDesktop;
    private bool _prevLeft;
    private bool _prevMid;
    private double _lastX = double.NaN;
    private double _lastY = double.NaN;

    public event Action<InputEvent>? Input;
    public long PointerEventCount { get; private set; }
    public long TransformCount { get; private set; }
    public string LastEventType { get; private set; } = "";
    public bool IsOnDesktop { get; private set; }

    public InputRelay()
    {
        _primary = Screen.PrimaryScreen?.Bounds ?? new Rectangle(0, 0, 1920, 1080);
        _timer.Tick += (_, _) => Tick();
        _timer.Start();
    }

    public bool Enabled
    {
        get => _enabled;
        set
        {
            if (_enabled == value) return;
            if (!value)
            {
                ResetState(true);
                _enabled = false;
            }
            else
            {
                ResetState(false);
                _enabled = true;
            }
        }
    }

    private void ResetState(bool sendLeave)
    {
        if (sendLeave)
        {
            if (_prevLeft) Emit(new InputEvent("pointerUp", double.IsNaN(_lastX) ? 0.5 : _lastX, double.IsNaN(_lastY) ? 0.5 : _lastY));
            if (_wasOnDesktop) Emit(new InputEvent("pointerLeave", 0, 0));
        }
        _wasOnDesktop = false;
        _prevLeft = false;
        _prevMid = false;
        _lastX = double.NaN;
        _lastY = double.NaN;
        IsOnDesktop = false;
    }

    private void Emit(InputEvent ev)
    {
        if (ev.Type == "transform") TransformCount++;
        else PointerEventCount++;
        LastEventType = ev.Type;
        try { Input?.Invoke(ev); } catch { /* upstream must never break polling */ }
    }

    private void Tick()
    {
        if (!_enabled) return;
        if (!NativeMethods.GetCursorPos(out var pt)) return;

        var inPrimary = pt.X >= _primary.Left && pt.X < _primary.Right && pt.Y >= _primary.Top && pt.Y < _primary.Bottom;
        var onDesktop = false;
        var nx = 0.5;
        var ny = 0.5;
        if (inPrimary)
        {
            var hit = NativeMethods.WindowFromPoint(pt);
            var root = hit != IntPtr.Zero ? NativeMethods.GetAncestor(hit, NativeMethods.GA_ROOT) : IntPtr.Zero;
            var cls = root != IntPtr.Zero ? NativeMethods.ClassName(root) : "";
            onDesktop = cls == "Progman" || cls == "WorkerW";
            // Normalized 0..1 coordinates stay correct at 125%/150% Windows DPI
            // scaling, where the page's CSS viewport is smaller than physical pixels.
            nx = Math.Clamp((double)(pt.X - _primary.Left) / Math.Max(1, _primary.Width), 0.0, 1.0);
            ny = Math.Clamp((double)(pt.Y - _primary.Top) / Math.Max(1, _primary.Height), 0.0, 1.0);
        }

        if (!onDesktop)
        {
            if (_wasOnDesktop || _prevLeft || _prevMid)
            {
                if (_prevLeft) Emit(new InputEvent("pointerUp", double.IsNaN(_lastX) ? nx : _lastX, double.IsNaN(_lastY) ? ny : _lastY));
                if (_wasOnDesktop) Emit(new InputEvent("pointerLeave", 0, 0));
            }
            _wasOnDesktop = false;
            _prevLeft = false;
            _prevMid = false;
            _lastX = double.NaN;
            _lastY = double.NaN;
            IsOnDesktop = false;
            return;
        }

        var leftDown = (NativeMethods.GetAsyncKeyState(NativeMethods.VK_LBUTTON) & 0x8000) != 0;
        var midDown = (NativeMethods.GetAsyncKeyState(NativeMethods.VK_MBUTTON) & 0x8000) != 0;

        if (!_wasOnDesktop)
        {
            _wasOnDesktop = true;
            _prevLeft = false;
            _prevMid = false;
            _lastX = nx;
            _lastY = ny;
            Emit(new InputEvent("pointer", nx, ny));
        }
        else if (Math.Abs(nx - _lastX) > 0.00005 || Math.Abs(ny - _lastY) > 0.00005)
        {
            _lastX = nx;
            _lastY = ny;
            Emit(new InputEvent("pointer", nx, ny));
        }

        if (leftDown && !_prevLeft) Emit(new InputEvent("pointerDown", nx, ny));
        else if (!leftDown && _prevLeft) Emit(new InputEvent("pointerUp", nx, ny));
        _prevLeft = leftDown;

        if (midDown && !_prevMid) Emit(new InputEvent("transform", nx, ny));
        _prevMid = midDown;

        IsOnDesktop = true;
    }

    public void Dispose()
    {
        Enabled = false;
        try { _timer.Stop(); _timer.Dispose(); } catch { /* ignore */ }
    }
}
