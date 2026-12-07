$root = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not (Test-Path "$root\web\node_modules")) {
  Push-Location "$root\web"
  npm install
  Pop-Location
}
Start-Process powershell -WorkingDirectory "$root\api" -ArgumentList "-NoExit", "-Command", "python -m uvicorn app.main:app --host 127.0.0.1 --port 8000"
Start-Process powershell -WorkingDirectory "$root\web" -ArgumentList "-NoExit", "-Command", "npm run dev"
Start-Sleep -Seconds 2
Start-Process "http://127.0.0.1:5173"
