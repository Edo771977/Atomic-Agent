$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
$f=[Windows.Forms.Form]::new(); $f.Text='Atomic inert UIA fixture'; $f.Width=420; $f.Height=220
$city=[Windows.Forms.TextBox]::new(); $city.Location=[Drawing.Point]::new(20,20); $city.Text='Ordinary city'; $city.AccessibleName='City'; $city.Width=200; $f.Controls.Add($city)
$password=[Windows.Forms.TextBox]::new(); $password.Location=[Drawing.Point]::new(20,60); $password.UseSystemPasswordChar=$true; $password.Text='InertUiaPasswordSentinel93m'; $password.AccessibleName='Private field'; $f.Controls.Add($password)
$secret=[Windows.Forms.TextBox]::new(); $secret.Location=[Drawing.Point]::new(20,100); $secret.Text='InertUiaPasswordSentinel93m'; $secret.AccessibleName='API key'; $f.Controls.Add($secret)
$f.Add_Shown({ [Console]::Out.WriteLine(('{"pid":'+$PID+',"window":'+$f.Handle.ToInt64()+'}')); [Console]::Out.Flush() })
[void]$f.Show()
[Windows.Forms.Application]::Run($f)
