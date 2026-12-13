# DiskLens - Developer 3 (Network + Security)

## Build
    make            -> build/libdev3.a
Zaroorat: g++ (C++17), libcurl aur OpenSSL (development packages).
Final link: build/libdev3.a -lcurl -lcrypto -pthread

## Merge
1. include/external.hpp ke 5 functions aap ke system mein maujood hon:
   logInfo, logWarning, logError, logSecurityEvent (Developer 1, logger)
   checkServerStatus (Developer 1, heartbeat) - true = backend reachable.
   Ye network::get() use kare aur khud reconnect() na chalaye.
2. Signatures alag hon to external.hpp ko un ke mutabiq badlein.
3. Sab functions namespace network:: aur security:: ke andar hain.

## Calls
- Startup: network::initializeClient(backendUrl), phir network::connect()
- Token milne par: network::setAuthToken(token)
- Requests: network::get / post / put (fail hone par unsent data caller rakhe)
- Scan se pehle: security::validateScanScope(path, allowedFolders)
- Scanner chalane se pehle: security::verifyExecutable(scannerPath, sha256)
- Thread: network::manageConnection(); band karne par network::stopConnectionManager()
