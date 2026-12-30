// Shared Win64 JOBOBJECT_EXTENDED_LIMIT_INFORMATION and creation attribute.
export const JOB_KILL_ON_CLOSE = 0x2000;
export const JOB_LIST_ATTRIBUTE = 0x0002000D;

/** Trusted Win64 ABI emitted in memory: no csc process, cached DLL or execution data on disk. */
export const WINDOWS_JOB_API = String.raw`
if([IntPtr]::Size -ne 8) { throw 'Tool jobs require a 64-bit Node/PowerShell host' }
$assembly=[AppDomain]::CurrentDomain.DefineDynamicAssembly([Reflection.AssemblyName]::new('AtomicToolNative'),[Reflection.Emit.AssemblyBuilderAccess]::Run)
$module=$assembly.DefineDynamicModule('Native')
$type=$module.DefineType('AtomicToolJob',[Reflection.TypeAttributes]'Public,Abstract,Sealed')
function Add-AtomicNative([string]$name,[Type]$result,[Type[]]$parameters,[string]$dll='kernel32.dll') {
  $method=$type.DefinePInvokeMethod($name,$dll,[Reflection.MethodAttributes]'Public,Static,PinvokeImpl',[Reflection.CallingConventions]::Standard,$result,$parameters,[Runtime.InteropServices.CallingConvention]::Winapi,[Runtime.InteropServices.CharSet]::Unicode)
  $attribute=[Reflection.Emit.CustomAttributeBuilder]::new([Runtime.InteropServices.DllImportAttribute].GetConstructor([Type[]]@([string])),[object[]]@($dll),[Reflection.FieldInfo[]]@([Runtime.InteropServices.DllImportAttribute].GetField('SetLastError'),[Runtime.InteropServices.DllImportAttribute].GetField('CharSet'),[Runtime.InteropServices.DllImportAttribute].GetField('ExactSpelling')),[object[]]@($true,[Runtime.InteropServices.CharSet]::Unicode,$true))
  $method.SetCustomAttribute($attribute)
  $method.SetImplementationFlags([Reflection.MethodImplAttributes]::PreserveSig)
}
Add-AtomicNative CreateJobObjectW ([IntPtr]) @([IntPtr],[string])
Add-AtomicNative ConvertStringSecurityDescriptorToSecurityDescriptorW ([bool]) @([string],[uint32],[IntPtr].MakeByRefType(),[uint32].MakeByRefType()) 'advapi32.dll'
Add-AtomicNative LocalFree ([IntPtr]) @([IntPtr])
Add-AtomicNative SetInformationJobObject ([bool]) @([IntPtr],[int],[IntPtr],[uint32])
Add-AtomicNative OpenJobObjectW ([IntPtr]) @([uint32],[bool],[string])
Add-AtomicNative OpenProcess ([IntPtr]) @([uint32],[bool],[int])
Add-AtomicNative IsProcessInJob ([bool]) @([IntPtr],[IntPtr],[bool].MakeByRefType())
Add-AtomicNative CloseHandle ([bool]) @([IntPtr])
Add-AtomicNative GetStdHandle ([IntPtr]) @([int])
Add-AtomicNative CreateProcessW ([bool]) @([string],[Text.StringBuilder],[IntPtr],[IntPtr],[bool],[uint32],[IntPtr],[IntPtr],[IntPtr],[IntPtr])
Add-AtomicNative InitializeProcThreadAttributeList ([bool]) @([IntPtr],[int],[uint32],[IntPtr].MakeByRefType())
Add-AtomicNative UpdateProcThreadAttribute ([bool]) @([IntPtr],[uint32],[IntPtr],[IntPtr],[IntPtr],[IntPtr],[IntPtr])
Add-AtomicNative DeleteProcThreadAttributeList ([void]) @([IntPtr])
Add-AtomicNative ResumeThread ([uint32]) @([IntPtr])
Add-AtomicNative WaitForSingleObject ([uint32]) @([IntPtr],[uint32])
Add-AtomicNative GetExitCodeProcess ([bool]) @([IntPtr],[int].MakeByRefType())
Add-AtomicNative QueryInformationJobObject ([bool]) @([IntPtr],[int],[IntPtr],[int],[IntPtr])
[void]$type.CreateType()
# Native job API ready
function Get-AtomicToolStartTime {
  # WMI's DMTF timestamp preserves microseconds. Use the same FILETIME identity
  # from GetProcessTimes via .NET, truncating only the sub-microsecond digit.
  $ticks=[Diagnostics.Process]::GetCurrentProcess().StartTime.ToUniversalTime().ToFileTimeUtc()
  return ($ticks-($ticks % 10)).ToString()
}
function New-AtomicBuffer([int]$size) {
  $buffer=[Runtime.InteropServices.Marshal]::AllocHGlobal($size)
  [Runtime.InteropServices.Marshal]::Copy([byte[]]::new($size),0,$buffer,$size)
  return $buffer
}
function New-AtomicToolJob([string]$name) {
  $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $descriptor=[IntPtr]::Zero; $length=[uint32]0; $job=[IntPtr]::Zero
  $attributes=New-AtomicBuffer 24; $limits=New-AtomicBuffer 144
  try {
    if(![AtomicToolJob]::ConvertStringSecurityDescriptorToSecurityDescriptorW(('O:'+$sid+'D:P(A;;GA;;;'+$sid+')(A;;GA;;;SY)(A;;GA;;;BA)'),1,[ref]$descriptor,[ref]$length)) { throw 'Cannot secure tool job' }
    # SECURITY_ATTRIBUTES (Win64): DWORD length @0, descriptor @8, BOOL inherit @16.
    [Runtime.InteropServices.Marshal]::WriteInt32($attributes,0,24)
    [Runtime.InteropServices.Marshal]::WriteIntPtr($attributes,8,$descriptor)
    $job=[AtomicToolJob]::CreateJobObjectW($attributes,$name)
    $errorCode=[Runtime.InteropServices.Marshal]::GetLastWin32Error()
    if($job -eq [IntPtr]::Zero -or $errorCode -eq 183) { throw 'Tool job unavailable or already exists' }
    # JOBOBJECT_EXTENDED_LIMIT_INFORMATION: BASIC_LIMIT.Flags @16; KILL_ON_JOB_CLOSE.
    [Runtime.InteropServices.Marshal]::WriteInt32($limits,16,0x${JOB_KILL_ON_CLOSE.toString(16)})
    if(![AtomicToolJob]::SetInformationJobObject($job,9,$limits,144)) { throw 'Cannot enforce tool job lifetime' }
    return $job
  } catch { if($job -ne [IntPtr]::Zero) { [void][AtomicToolJob]::CloseHandle($job) }; throw }
  finally {
    if($descriptor -ne [IntPtr]::Zero) { [void][AtomicToolJob]::LocalFree($descriptor) }
    [Runtime.InteropServices.Marshal]::FreeHGlobal($attributes); [Runtime.InteropServices.Marshal]::FreeHGlobal($limits)
  }
}
function Start-AtomicToolJob([IntPtr]$job,[string]$executable,[string]$arguments,[bool]$awaitRelease=$false) {
  # Win64 STARTUPINFOEX: size 112; STARTUPINFO.Flags @60, std handles @80/88/96,
  # attribute-list @104. PROCESS_INFORMATION: handles @0/8, PID/TID @16/20.
  $startup=New-AtomicBuffer 112; $process=New-AtomicBuffer 24; $jobs=New-AtomicBuffer 8
  $attributes=[IntPtr]::Zero; $size=[IntPtr]::Zero; $initialized=$false; $created=$false
  try {
    [Runtime.InteropServices.Marshal]::WriteInt32($startup,0,112)
    [Runtime.InteropServices.Marshal]::WriteInt32($startup,60,0x100)
    [Runtime.InteropServices.Marshal]::WriteIntPtr($startup,80,[AtomicToolJob]::GetStdHandle(-10))
    [Runtime.InteropServices.Marshal]::WriteIntPtr($startup,88,[AtomicToolJob]::GetStdHandle(-11))
    [Runtime.InteropServices.Marshal]::WriteIntPtr($startup,96,[AtomicToolJob]::GetStdHandle(-12))
    [void][AtomicToolJob]::InitializeProcThreadAttributeList([IntPtr]::Zero,1,0,[ref]$size)
    if($size -eq [IntPtr]::Zero) { throw 'Tool job creation attributes unavailable' }
    $attributes=[Runtime.InteropServices.Marshal]::AllocHGlobal($size)
    $initialized=[AtomicToolJob]::InitializeProcThreadAttributeList($attributes,1,0,[ref]$size)
    if(!$initialized) { throw 'Cannot initialize tool job attributes' }
    [Runtime.InteropServices.Marshal]::WriteIntPtr($jobs,$job)
    if(![AtomicToolJob]::UpdateProcThreadAttribute($attributes,0,[IntPtr]0x${JOB_LIST_ATTRIBUTE.toString(16).padStart(8,"0").toUpperCase()},$jobs,[IntPtr]8,[IntPtr]::Zero,[IntPtr]::Zero)) { throw 'Tool job creation-time assignment unavailable' }
    [Runtime.InteropServices.Marshal]::WriteIntPtr($startup,104,$attributes)
    # lpCurrentDirectory is a pointer: PowerShell binds $null to an empty [string].
    $flags=0x08080000
    if($awaitRelease) { $flags=$flags -bor 4 } # CREATE_SUSPENDED
    $created=[AtomicToolJob]::CreateProcessW($executable,[Text.StringBuilder]::new(('"'+$executable+'" '+$arguments)),[IntPtr]::Zero,[IntPtr]::Zero,$true,$flags,[IntPtr]::Zero,[IntPtr]::Zero,$startup,$process)
    if(!$created) { throw ('Cannot start tool runner in job: '+[Runtime.InteropServices.Marshal]::GetLastWin32Error()) }
    if($awaitRelease) {
      # Only the parent can release the suspended shell. Read exactly one
      # byte so the command inherits the remaining answer on the same pipe.
      [Console]::OpenStandardError().WriteByte(0)
      if([Console]::OpenStandardInput(1).ReadByte() -ne 1) { throw 'Launch cancelled' }
      $thread=[Runtime.InteropServices.Marshal]::ReadIntPtr($process,8)
      if([AtomicToolJob]::ResumeThread($thread) -ne 1) { throw 'Cannot release tool job' }
    }
    $handle=[Runtime.InteropServices.Marshal]::ReadIntPtr($process,0)
    [void][AtomicToolJob]::WaitForSingleObject($handle,[uint32]::MaxValue)
    $code=0; if(![AtomicToolJob]::GetExitCodeProcess($handle,[ref]$code)) { throw 'Cannot read tool runner exit code' }
    return $code
  } finally {
    if($created) { [void][AtomicToolJob]::CloseHandle([Runtime.InteropServices.Marshal]::ReadIntPtr($process,8)); [void][AtomicToolJob]::CloseHandle([Runtime.InteropServices.Marshal]::ReadIntPtr($process,0)) }
    if($initialized) { [AtomicToolJob]::DeleteProcThreadAttributeList($attributes) }
    if($attributes -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::FreeHGlobal($attributes) }
    [Runtime.InteropServices.Marshal]::FreeHGlobal($startup); [Runtime.InteropServices.Marshal]::FreeHGlobal($process); [Runtime.InteropServices.Marshal]::FreeHGlobal($jobs)
  }
}
function Test-AtomicToolJob([int]$processId,[string]$name) {
  $job=[AtomicToolJob]::OpenJobObjectW(4,$false,$name); $process=[AtomicToolJob]::OpenProcess(0x1000,$false,$processId)
  try {
    $found=$false
    if($job -eq [IntPtr]::Zero -or $process -eq [IntPtr]::Zero -or ![AtomicToolJob]::IsProcessInJob($process,$job,[ref]$found)) { throw 'Tool job membership unavailable' }
    return $found
  } finally { if($process -ne [IntPtr]::Zero) { [void][AtomicToolJob]::CloseHandle($process) }; if($job -ne [IntPtr]::Zero) { [void][AtomicToolJob]::CloseHandle($job) } }
}
function Get-AtomicToolJobActive([IntPtr]$job) {
  $buffer=New-AtomicBuffer 48
  try {
    if(![AtomicToolJob]::QueryInformationJobObject($job,1,$buffer,48,[IntPtr]::Zero)) { throw 'Cannot query tool job' }
    return [Runtime.InteropServices.Marshal]::ReadInt32($buffer,40)
  } finally { [Runtime.InteropServices.Marshal]::FreeHGlobal($buffer) }
}`;
