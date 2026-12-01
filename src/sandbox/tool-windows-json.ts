/** Signed system CLR serializer; no Utility cmdlet discovery or payload spool. */
export const WINDOWS_JSON_API = String.raw`
[void][Reflection.Assembly]::Load('System.Web.Extensions, Version=4.0.0.0, Culture=neutral, PublicKeyToken=31bf3856ad364e35')
$atomicJson=[System.Web.Script.Serialization.JavaScriptSerializer]::new()
$atomicJson.MaxJsonLength=[int]::MaxValue
`;
