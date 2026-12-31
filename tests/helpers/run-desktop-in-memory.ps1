param([string]$Root = $env:CURSADO_UPDATE_TEST_ROOT)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$provider = New-Object Microsoft.CSharp.CSharpCodeProvider
$parameters = New-Object System.CodeDom.Compiler.CompilerParameters
$parameters.GenerateInMemory = $true
$parameters.GenerateExecutable = $false
$parameters.CompilerOptions = '/optimize+'
$parameters.ReferencedAssemblies.AddRange([string[]]@('System.dll', 'System.Core.dll', 'System.Windows.Forms.dll', 'System.Drawing.dll', 'System.Web.Extensions.dll', 'System.IO.Compression.dll', 'System.IO.Compression.FileSystem.dll'))
$sources = [string[]](@('desktop/Updates.cs', 'desktop/UpdateDialog.cs', 'desktop/Cursado.cs', 'tests/helpers/desktop-build-status-harness.cs') | ForEach-Object { (Resolve-Path -LiteralPath $_).ProviderPath })
$compiled = $provider.CompileAssemblyFromFile($parameters, $sources)
if ($compiled.Errors.HasErrors) { throw (($compiled.Errors | ForEach-Object { $_.ToString() }) -join "`n") }
try { $compiled.CompiledAssembly.GetType('DesktopBuildStatusHarness').GetMethod('Run').Invoke($null, [object[]]@($Root)) | Out-Null }
catch { throw $_.Exception.GetBaseException() }
finally { $provider.Dispose() }
