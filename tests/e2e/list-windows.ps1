# Lists the visible top-level windows as JSON (handle, process id, process name, class, title),
# asks one window to close, or lists a process together with every process started below it:
#   list-windows.ps1 [-Close <handle>] [-Tree <process id>]
param([long]$Close = 0, [int]$Tree = 0)

# Window titles are written as UTF-8, whatever code page the console has.
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

if ($Tree -ne 0) {
  $all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, CreationDate
  # A process keeps the number of its parent after the parent has ended, and Windows gives such
  # a number to a new process: a child counts only if it is not older than its parent.
  $born = @{}
  foreach ($p in $all) { if ([int]$p.ProcessId -eq $Tree) { $born[$Tree] = $p.CreationDate } }
  if (-not $born.ContainsKey($Tree)) { Write-Output '[]'; exit 0 }
  $grew = $true
  while ($grew) {
    $grew = $false
    foreach ($p in $all) {
      $id = [int]$p.ProcessId
      $parent = [int]$p.ParentProcessId
      if ($born.ContainsKey($parent) -and -not $born.ContainsKey($id) -and $p.CreationDate -ge $born[$parent]) {
        $born[$id] = $p.CreationDate
        $grew = $true
      }
    }
  }
  ConvertTo-Json -InputObject @($born.Keys | ForEach-Object { [int]$_ }) -Compress
  exit 0
}

Add-Type @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class TopWindows {
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hWnd, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr hWnd, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr w, IntPtr l);
  public static List<string[]> All() {
    var list = new List<string[]>();
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var t = new StringBuilder(512); GetWindowText(h, t, 512);
      var c = new StringBuilder(256); GetClassName(h, c, 256);
      uint pid; GetWindowThreadProcessId(h, out pid);
      list.Add(new string[] { h.ToInt64().ToString(), pid.ToString(), c.ToString(), t.ToString() });
      return true;
    }, IntPtr.Zero);
    return list;
  }
}
"@

if ($Close -ne 0) {
  # WM_CLOSE
  [void][TopWindows]::PostMessage([IntPtr]$Close, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)
  Write-Output '{"closed":true}'
  exit 0
}

$rows = foreach ($w in [TopWindows]::All()) {
  $name = ''
  try { $name = (Get-Process -Id ([int]$w[1]) -ErrorAction Stop).ProcessName } catch {}
  [pscustomobject]@{ handle = $w[0]; pid = [int]$w[1]; process = $name; class = $w[2]; title = $w[3] }
}
ConvertTo-Json -InputObject @($rows) -Compress
