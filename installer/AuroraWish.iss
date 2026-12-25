[Setup]
AppId={{8F3C2A6E-5B1D-4C7A-9E2F-1A6B3C4D5E7F}
AppName=Aurora Wish
AppVersion=0.1.0
AppPublisher=fadesinc
DefaultDirName={autopf}\AuroraWish
DefaultGroupName=Aurora Wish
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\dist
OutputBaseFilename=AuroraWish-Setup
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
DisableProgramGroupPage=yes
CloseApplications=no
SetupLogging=yes
UninstallDisplayName=Aurora Wish
UninstallDisplayIcon={app}\AuroraWish.exe

[Files]
Source: "..\app\AuroraWish.exe"; DestDir: "{app}"
Source: "..\LICENSE"; DestDir: "{app}"

[Tasks]
Name: "autostart"; Description: "Start Aurora Wish when I sign in"; Flags: checkedonce
Name: "desktopicon"; Description: "Create a desktop shortcut"; Flags: unchecked

[Icons]
Name: "{group}\Aurora Wish"; Filename: "{app}\AuroraWish.exe"
Name: "{group}\Preview & Controls"; Filename: "{app}\AuroraWish.exe"; Parameters: "--preview"
Name: "{group}\Uninstall Aurora Wish"; Filename: "{uninstallexe}"
Name: "{autodesktop}\Aurora Wish"; Filename: "{app}\AuroraWish.exe"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "AuroraWish"; ValueData: """{app}\AuroraWish.exe"" --autostart"; Flags: uninsdeletevalue; Tasks: autostart

[Run]
Filename: "{app}\AuroraWish.exe"; Description: "Launch Aurora Wish"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{app}\AuroraWish.exe"; Parameters: "--stop"; Flags: runhidden waituntilterminated; RunOnceId: "StopAuroraWish"

[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
begin
  if FileExists(ExpandConstant('{app}\AuroraWish.exe')) then
    Exec(ExpandConstant('{app}\AuroraWish.exe'), '--stop', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Result := '';
end;
