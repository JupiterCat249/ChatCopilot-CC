@echo off
title ChatCopilot Launcher

:: Navigate to the backend directory
pushd "%~dp0backend"

:: == Step 1: Find a suitable Python command (>= 3.12) ==
set "PY_CMD="
set "PY_INSTALL_ATTEMPTED=0"

:: Check for py -3.12, py -3.13, etc. then fallback to python
py -3.12 --version >nul 2>&1 && set "PY_CMD=py -3.12" && goto :found_python
py -3.13 --version >nul 2>&1 && set "PY_CMD=py -3.13" && goto :found_python
python --version >nul 2>&1 && python -c "import sys; sys.exit(0 if sys.version_info >= (3,12) else 1)" && set "PY_CMD=python" && goto :found_python

:no_python
IF "%PY_INSTALL_ATTEMPTED%"=="1" (
    echo [ERROR] Python 3.12 or higher is required but was not found.
    echo Automatic Python installation did not complete successfully.
    echo Please install Python 3.12+ manually and make sure it's in your PATH.
    echo Download: https://www.python.org/downloads/
    pause
    goto :end
)

set "PY_INSTALL_ATTEMPTED=1"
echo Python 3.12 or higher was not found.
echo Trying to install Python 3.12 automatically with winget...
echo.

where winget >nul 2>&1
IF %ERRORLEVEL% NEQ 0 (
    echo [ERROR] winget was not found on this computer.
    echo Please install Python 3.12+ manually and make sure it's in your PATH.
    echo Download: https://www.python.org/downloads/
    pause
    goto :end
)

winget install -e --id Python.Python.3.12 --accept-package-agreements --accept-source-agreements
IF %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Failed to install Python automatically.
    echo Please install Python 3.12+ manually and make sure it's in your PATH.
    echo Download: https://www.python.org/downloads/
    pause
    goto :end
)

echo.
echo Python installation finished. Re-checking Python...
set "PY_CMD="
py -3.12 --version >nul 2>&1 && set "PY_CMD=py -3.12" && goto :found_python
python --version >nul 2>&1 && python -c "import sys; sys.exit(0 if sys.version_info >= (3,12) else 1)" && set "PY_CMD=python" && goto :found_python

echo [ERROR] Python was installed, but it is still not available in PATH.
echo Please close this window and run start.cmd again, or restart Windows.
pause
goto :end

:found_python
echo Using Python: %PY_CMD%
%PY_CMD% --version

:: == Step 2: Check for dependencies flag file ==
IF EXIST ".deps_installed" (
    powershell -NoProfile -ExecutionPolicy Bypass -Command "if ((Test-Path 'requirements.txt') -and ((Get-Item '.deps_installed').LastWriteTime -ge (Get-Item 'requirements.txt').LastWriteTime)) { exit 0 } else { exit 1 }" >nul 2>&1
    IF ERRORLEVEL 1 (
        echo Dependency list has changed. Updating Python packages...
    ) ELSE (
        %PY_CMD% -c "import fastapi, uvicorn, websockets, aiohttp, multidict, httpx, pydantic, tiktoken, multipart, markdown, tzdata" >nul 2>&1
        IF ERRORLEVEL 1 (
            echo Dependency check failed. Repairing Python packages...
        ) ELSE (
            echo Dependencies are already installed and up to date.
            goto :start_app
        )
    )
)

:: == Step 3: Install dependencies if flag file not found ==
echo.
echo Installing required Python packages.
echo This may take a few minutes, please wait...
echo.

%PY_CMD% -m pip install -r requirements.txt

IF %ERRORLEVEL% NEQ 0 (
    echo.
    echo ===============================================================
    echo [ERROR] Failed to install Python dependencies.
    echo Please check your internet connection and ensure you have
    echo Python and pip correctly installed.
    echo You can also try running this command manually:
    echo %PY_CMD% -m pip install -r requirements.txt
    echo ===============================================================
    echo.
    pause
    goto :end
)

echo.
echo Dependencies installed successfully!

:: Create the flag file for future launches
echo Installation complete on %DATE% %TIME% > .deps_installed

:: == Step 4: Start the application ==
:start_app
echo.
echo Starting Chat Copilot...
%PY_CMD% start.py
pause

:end
popd
