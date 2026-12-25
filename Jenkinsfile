pipeline {
    agent any

    options {
        timestamps()
        disableConcurrentBuilds()
    }

    stages {
        stage('Checkout') {
            steps {
                checkout scm
            }
        }

        stage('Static Analysis (cppcheck)') {
            steps {
                script {
                    if (isUnix()) {
                        sh '''
                            mkdir -p agent/build
                            cppcheck --enable=warning,performance,portability \
                                     --std=c++17 \
                                     --suppress=missingIncludeSystem \
                                     --suppress=missingInclude \
                                     -j 4 \
                                     --xml --xml-version=2 \
                                     agent/common agent/core agent/authentication agent/jobs \
                                     agent/network agent/pairing agent/registration agent/reporting \
                                     agent/scanner agent/security agent/main.cpp \
                                     2> agent/build/cppcheck.xml || true
                        '''
                    } else {
                        powershell '''
                            New-Item -ItemType Directory -Force -Path agent\\build | Out-Null
                            cppcheck --enable=warning,performance,portability `
                                     --std=c++17 `
                                     --suppress=missingIncludeSystem `
                                     --suppress=missingInclude `
                                     -j 4 `
                                     --xml --xml-version=2 `
                                     agent\\common agent\\core agent\\authentication agent\\jobs `
                                     agent\\network agent\\pairing agent\\registration agent\\reporting `
                                     agent\\scanner agent\\security agent\\main.cpp `
                                     2> agent\\build\\cppcheck.xml
                        '''
                    }
                }
            }
        }

        stage('Build') {
            steps {
                script {
                    if (isUnix()) {
                        sh '''
                            cd agent
                            make clean
                            make -j4
                            make -j4 API=mock
                        '''
                    } else {
                        powershell '''
                            cd agent
                            $build = "build"
                            $objDir = "$build\\obj-mock"
                            New-Item -ItemType Directory -Force -Path $build, $objDir, "$build\\test scanner dir", "include\\nlohmann" | Out-Null
                            if (-not (Test-Path "include\\nlohmann\\json.hpp")) {
                                Invoke-WebRequest -Uri "https://github.com/nlohmann/json/releases/download/v3.11.3/json.hpp" -OutFile "include\\nlohmann\\json.hpp" -UseBasicParsing
                            }
                            $flags = @("-std=c++17", "-O2", "-Wall", "-Wextra", "-Wpedantic", "-pthread", "-Iinclude")
                            if (Test-Path "E:\\DiskLens\\DiskLens\\agent\\include") { $flags += @("-I", "E:\\DiskLens\\DiskLens\\agent\\include") }
                            $modules = @(
                              "common\\utility.cpp", "common\\logger.cpp", "core\\config_manager.cpp", "core\\agent_state.cpp",
                              "core\\agent.cpp", "core\\lifecycle_manager.cpp", "registration\\device_info.cpp", "registration\\registration.cpp",
                              "authentication\\agent_auth.cpp", "authentication\\credential_manager.cpp", "authentication\\session_manager.cpp",
                              "pairing\\local_approval.cpp", "pairing\\pairing_code.cpp", "pairing\\pairing_manager.cpp",
                              "network\\communication.cpp", "network\\connection_manager.cpp", "network\\heartbeat.cpp",
                              "reporting\\progress_reporter.cpp", "reporting\\error_reporter.cpp", "reporting\\result_reporter.cpp",
                              "security\\command_validator.cpp", "security\\credential_store.cpp", "security\\integrity_checker.cpp",
                              "security\\path_validator.cpp", "security\\permission_manager.cpp", "security\\tls_validator.cpp",
                              "jobs\\job_manager.cpp", "jobs\\job_queue.cpp", "jobs\\job_scheduler.cpp",
                              "scanner\\scan_manager.cpp", "scanner\\scanner_process.cpp", "scanner\\scanner_bridge.cpp", "scanner\\scanner_engine.cpp",
                              "network\\mock_api_client.cpp"
                            )
                            foreach ($m in $modules) {
                              $obj = "$objDir\\" + ($m -replace '\\.cpp$', '.o')
                              New-Item -ItemType Directory -Force -Path (Split-Path $obj) | Out-Null
                              & g++ @flags -c $m -o $obj
                              if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
                            }
                            $curlDll = (Get-ChildItem "C:\\Program Files\\Git\\mingw64\\bin\\libcurl*.dll" | Select-Object -First 1).FullName
                            $cryptoDll = "C:\\Program Files\\Git\\mingw64\\bin\\libcrypto-3-x64.dll"
                            & g++ @flags -static-libgcc -static-libstdc++ "scanner\\scanner_engine.cpp" "scanner\\scanner_engine_main.cpp" -o "$build\\disklens-scanner.exe" -pthread $cryptoDll
                            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
                            & g++ @flags -static-libgcc -static-libstdc++ "tests\\fake_scanner.cpp" -o "$build\\fake_scanner.exe"
                            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
                            Copy-Item "$build\\fake_scanner.exe" "$build\\test scanner dir\\fake_scanner.exe" -Force
                        '''
                    }
                }
            }
        }

        stage('Test') {
            steps {
                script {
                    if (isUnix()) {
                        sh '''
                            cd agent
                            make test API=mock
                        '''
                    } else {
                        powershell '''
                            cd agent
                            $build = "build"
                            $objDir = "$build\\obj-mock"
                            $env:PATH = "C:\\Program Files\\Git\\mingw64\\bin;" + $env:PATH
                            $curlDll = (Get-ChildItem "C:\\Program Files\\Git\\mingw64\\bin\\libcurl*.dll" | Select-Object -First 1).FullName
                            $cryptoDll = "C:\\Program Files\\Git\\mingw64\\bin\\libcrypto-3-x64.dll"
                            $modules = @(
                              "common\\utility.cpp", "common\\logger.cpp", "core\\config_manager.cpp", "core\\agent_state.cpp",
                              "core\\agent.cpp", "core\\lifecycle_manager.cpp", "registration\\device_info.cpp", "registration\\registration.cpp",
                              "authentication\\agent_auth.cpp", "authentication\\credential_manager.cpp", "authentication\\session_manager.cpp",
                              "pairing\\local_approval.cpp", "pairing\\pairing_code.cpp", "pairing\\pairing_manager.cpp",
                              "network\\communication.cpp", "network\\connection_manager.cpp", "network\\heartbeat.cpp",
                              "reporting\\progress_reporter.cpp", "reporting\\error_reporter.cpp", "reporting\\result_reporter.cpp",
                              "security\\command_validator.cpp", "security\\credential_store.cpp", "security\\integrity_checker.cpp",
                              "security\\path_validator.cpp", "security\\permission_manager.cpp", "security\\tls_validator.cpp",
                              "jobs\\job_manager.cpp", "jobs\\job_queue.cpp", "jobs\\job_scheduler.cpp",
                              "scanner\\scan_manager.cpp", "scanner\\scanner_process.cpp", "scanner\\scanner_bridge.cpp", "scanner\\scanner_engine.cpp",
                              "network\\mock_api_client.cpp"
                            )
                            $objs = $modules | ForEach-Object { "$objDir\\" + ($_ -replace '\\.cpp$', '.o') }
                            $testFlags = @("-std=c++17", "-O2", "-static-libgcc", "-static-libstdc++", "-Iinclude")
                            if (Test-Path "E:\\DiskLens\\DiskLens\\agent\\include") { $testFlags += @("-I", "E:\\DiskLens\\DiskLens\\agent\\include") }
                            $tests = @("test_common", "test_config", "test_state", "test_modules", "test_agent", "test_security_gate")
                            foreach ($t in $tests) {
                              & g++ @testFlags "tests\\$t.cpp" @objs -o "$build\\$t.exe" -pthread $curlDll $cryptoDll -lcrypt32
                              if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
                              & ".\\$build\\$t.exe"
                              if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
                            }
                            & g++ @testFlags "tests\\test_portability.cpp" @objs -o "$build\\test_portability.exe" -pthread $curlDll $cryptoDll -lcrypt32
                            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
                            $fakeSha = (Get-FileHash "$build\\fake_scanner.exe" -Algorithm SHA256).Hash.ToLower()
                            & ".\\$build\\test_portability.exe" "$build\\test scanner dir\\fake_scanner.exe" $fakeSha
                            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

                            & g++ @testFlags "tests\\test_scanner_engine.cpp" @objs -o "$build\\test_scanner_engine.exe" -pthread $curlDll $cryptoDll -lcrypt32
                            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
                            $engineSha = (Get-FileHash "$build\\disklens-scanner.exe" -Algorithm SHA256).Hash.ToLower()
                            & ".\\$build\\test_scanner_engine.exe" "$build\\disklens-scanner.exe" $engineSha
                            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
                        '''
                    }
                }
            }
        }

        stage('SonarQube Analysis') {
            steps {
                script {
                    try {
                        def scannerHome = tool 'SonarQubeScanner'
                        withSonarQubeEnv('SonarQube') {
                            if (isUnix()) {
                                sh "${scannerHome}/bin/sonar-scanner"
                            } else {
                                bat "${scannerHome}\\bin\\sonar-scanner.bat"
                            }
                        }
                        env.SONAR_RAN = 'true'
                    } catch (err) {
                        echo "SonarQubeScanner not configured or unavailable, skipping: ${err.message}"
                        env.SONAR_RAN = 'false'
                    }
                }
            }
        }

        stage('Quality Gate') {
            when {
                expression { env.SONAR_RAN == 'true' }
            }
            steps {
                timeout(time: 5, unit: 'MINUTES') {
                    sleep 45
                    waitForQualityGate abortPipeline: true
                }
            }
        }
    }
}
