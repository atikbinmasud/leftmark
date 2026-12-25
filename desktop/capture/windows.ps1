# Prints one line of JSON every few seconds: open apps, open folders and recently opened documents.
# It never reads window titles, keystrokes or the contents of any file.
param([double]$Since, [int]$Every = 15, [int]$ParentId = 0)
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$recent = [Environment]::GetFolderPath('Recent')
$epoch = [DateTime]::SpecifyKind([DateTime]'1970-01-01', 'Utc')
$checked = $epoch.AddMilliseconds($Since)
$names = @{}
$skip = 'explorer', 'ApplicationFrameHost', 'TextInputHost', 'SystemSettings', 'ShellExperienceHost', 'SearchHost', 'StartMenuExperienceHost', 'LockApp', 'Leftmark', 'electron'
$shell = New-Object -ComObject Shell.Application

while ($true) {
  if ($ParentId -and -not (Get-Process -Id $ParentId)) { exit }
  $items = New-Object System.Collections.ArrayList

  foreach ($process in Get-Process) {
    if ($process.MainWindowHandle -eq 0 -or $skip -contains $process.ProcessName) { continue }
    $path = $process.Path
    if (-not $path) { continue }
    if (-not $names.ContainsKey($path)) {
      $label = [Diagnostics.FileVersionInfo]::GetVersionInfo($path).FileDescription
      if (-not $label) { $label = $process.ProcessName }
      $names[$path] = $label.Trim()
    }
    [void]$items.Add(@{ kind = 'app'; target = $path; title = $names[$path] })
  }

  foreach ($window in $shell.Windows()) {
    $folder = $window.Document.Folder.Self
    if ($folder -and $folder.Path -match '^[A-Za-z]:\\') {
      [void]$items.Add(@{ kind = 'folder'; target = $folder.Path; title = $folder.Name })
    }
  }

  $newest = $checked
  $space = $shell.NameSpace($recent)
  foreach ($link in Get-ChildItem -LiteralPath $recent -Filter *.lnk | Where-Object { $_.LastWriteTimeUtc -gt $checked } | Select-Object -First 60) {
    if ($link.LastWriteTimeUtc -gt $newest) { $newest = $link.LastWriteTimeUtc }
    # GetLink keeps names in every script intact.
    $target = $space.ParseName($link.Name).GetLink.Path
    if ($target -match '^[A-Za-z]:\\' -and (Test-Path -LiteralPath $target -PathType Leaf)) {
      $at = [math]::Round(($link.LastWriteTimeUtc - $epoch).TotalMilliseconds)
      [void]$items.Add(@{ kind = 'file'; target = $target; title = (Split-Path -Leaf $target); at = $at })
    }
  }
  $checked = $newest

  [Console]::Out.WriteLine((ConvertTo-Json -Compress -Depth 4 -InputObject @{ items = @($items) }))
  [Console]::Out.Flush()
  Start-Sleep -Seconds $Every
}
