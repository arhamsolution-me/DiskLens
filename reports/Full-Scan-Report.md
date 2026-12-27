# DiskLens | Full Scan aur Result Upload
Engineering report • 26 December 2026 • Windows • C++ agent, Node.js backend, React dashboard

## 01 / Executive summary
**Final local run mein 147,180 scanned files ke 147,180 records database mein mile.** Job queue karne se completion aur count verification tak 150.443 seconds lage. Is duration mein scanning, hashing, upload aur final duplicate processing shamil hain.

| Indicator | Verified result |
|---|---|
| Scan target | Windows C drive, full_scan mode |
| Scanned / saved | 147,180 / 147,180 |
| Count difference | 0 |
| Upload requests | 29 × 5,000 records aur 1 × 2,180 records |
| Duplicate groups | 10,947 |
| Groups mein shamil files | 44,582 |
| Final run ke upload errors / retries | Logs mein 0 / 0 |
| Queue se verification tak | 2 min 30.443 sec |

**Release status.** Updated agent aur scanner Downloads mein install kiye gaye. Project ka download ZIP bhi update aur verify hua. PostgreSQL COPY local database par verify hua. Live Supabase project par abhi REST fallback test hua hai.

**Scope.** Full scan ne configured C drive traverse ki. Hidden files, package directories, configured system folders, agent data aur Windows reparse points skip huay. D drive is run mein shamil nahi thi. Count match se har file ke metadata ki individual accuracy prove nahi hoti.

**Data safety.** Full scan ke liye temporary account aur local PostgreSQL cluster use hua. File contents upload nahi kiye gaye. Metadata mein names, paths, extensions, sizes, timestamps aur available hashes shamil thay. Test ke baad temporary account aur database clean up huay. Original duplicate files delete nahi ki gayin.

## 02 / Pehle kya masla tha
5,000 records ki batch se agent ki HTTP requests kam hoti thin, lekin backend ek batch ke liye multiple database calls karta tha. Har file ka hash unique ho to purane flow mein 100 lookup requests aur 10 sequential writes tak ho sakti thin.

| Masla | Asar | Implemented fix |
|---|---|---|
| Poori JSON string par blocked words ki checking | token ya content jaise names ki wajah se valid batch reject ho sakti thi | Sirf allowed metadata keys aur primitive values accept hoti hain |
| Failed request ko uploaded count karna | Dashboard completion aur actual database rows alag ho sakti thin | Server ka accepted count verify hota hai |
| In-memory retry queue | Restart par unsent results lose hone ka risk tha | SQLite mein pending batches aur final status save hote hain |
| Do job polling loops | Same offset ki batch dobara process ho rahi thi | Single polling worker aur SQLite transaction mein offset guard |
| Scanner response timeout | Purane ya empty results reuse hone ka risk tha | Fresh response, job ID, offset, total aur hasMore checks |
| Har batch par duplicate lookups | Large jobs mein repeated database work | COPY mode mein end par grouping. REST fallback mein bounded requests |
| Dashboard ki 50-page cap | 50,000 se zyada files incomplete dikh sakti thin | Total ke mutabiq pagination aur subsequent pages par records-only requests |

**Root cause ka evidence.** Ek diagnostic run mein agent 45,000 records confirmed dikha raha tha jab database mein 35,000 rows thin. Do polling loops same offset read kar sakte thay. Final count check ne job ko successful mark hone se roka. Fix ke baad naye full scan mein agent aur database ke totals match huay.

## 03 / Naya upload flow
**1. Directory scan.** Scanner parallel directory traversal karta hai. File identity aur exact path dono check karke repeated entries filter karta hai. Files size ke mutabiq group hoti hain.

**2. Hashing aur streaming.** Directory traversal ke baad matching size wali files ke SHA-256 hashes calculate hote hain. Metadata ready hote hi scanner pages publish karta hai. Upload hashing ke saath overlap hota hai. Purane scanner clients ke liye non-streaming flow bhi maujood hai.

**3. Persistent queue.** Agent apne data folder mein uploads.sqlite use karta hai. Batch append karne se pehle current offset transaction ke andar check hota hai. Ek page mein maximum 5,000 entries hoti hain. Long paths ki wajah se metadata lagbhag 3 MB tak pohanch jaye to batch split hoti hai.

**4. Transport.** Agent 3 tak independent requests parallel bhej sakta hai. 4 KB se bari result requests par gzip try hoti hai aur compressed body chhoti ho to use hoti hai. Result timeout 30 se 120 seconds hua. HTTP 401 par authentication refresh aur temporary network, 408, 429 aur server errors par limited retries hain.

**5. Confirmation aur recovery.** Accepted record count match ho to queue payload clear hota hai. Fully queued job ki final upload interrupt ho to agent pending work dobara check karta hai. Successful final acknowledgement ke baad related queue entries remove hoti hain. Directory walk ya incomplete hashing ko process restart se resume karna abhi supported nahi hai.

**6. Database processing.** Backend device ownership aur job status verify karta hai. PostgreSQL mode mein CSV data COPY ke zariye temporary staging table mein jata hai. Transaction job ID aur path par upsert karti hai. Completion par expected row count check aur size plus hash ke mutabiq duplicate grouping hoti hai.

**7. Compatibility.** DATABASE_URL absent ho to backend Supabase REST use karta hai. Migration 007 available ho to save_scan_batch function call hota hai. Function unavailable ho to compatible queries chalti hain. Is fallback mein first-batch checks, 90-hash chunks, 8 tak parallel lookups aur 2,500-row writes use hoti hain. Duplicate processing is mode mein batch-wise hoti hai.

## 04 / Performance aur measurements
| Metric | Local PostgreSQL COPY | Connected Supabase REST |
|---|---|---|
| Data | C drive full scan | 5,005 synthetic files |
| Saved records | 147,180 | 5,005 |
| 5,000-record request | 1.634 sec average, 29 samples | 20.697 sec, 1 sample |
| Remaining request | 2,180 records in 1.447 sec | 5 records in 1.452 sec |
| End-to-end time | 150.443 sec | 38.706 sec |
| Duplicate groups | 10,947 | 1 |
| Verification | Direct saved row count | Results API, duplicate count aur reclaimable size |

**Reading the numbers.** Local full scan ki overall throughput lagbhag 978 records/sec thi. Is mein scanning aur hashing ka waqt bhi shamil hai. Parallel requests ki durations add karke upload ka wall-clock time calculate nahi kiya ja sakta. Local aur remote runs ke data aur network alag thay, is liye in se cloud speedup ka fixed multiplier establish nahi hota.

**Local batch distribution.** 29 full batches ka minimum 1.119 sec, median 1.551 sec, average 1.634 sec aur maximum 2.491 sec tha. Chhoti batch in figures se exclude ki gayi hai.

**Batch timings (ms), completion order.** 1599, 1736, 2092, 2110, 1802, 2230, 2237, 1283, 1584, 1682, 2145, 2489, 2491, 1336, 1349, 1551, 1248, 1557, 1562, 1119, 1395, 1394, 1314, 1325, 1445, 1151, 1355, 1360, 1459

**Duplicate figures.** 44,582 files duplicate groups mein shamil thin. Agar har group ki ek copy rakhi jaye to mathematically 33,635 additional copies banti hain. Is se safe deletion ya recoverable disk space ki guarantee nahi milti. Full-drive reclaimable bytes is run mein verify nahi huay.

## 05 / Dashboard aur testing
Dashboard aur Scans page par confirmed records, total files, percentage, remaining records, files/sec aur estimated time dikhane ka component add hua. Retry, stale update aur finalization ke states bhi add huay. Overview active job ke dauran visible tab par takriban har 3 seconds mein jobs refresh karta hai.

**Progress ka matlab.** Scan percentage aur upload percentage alag hain. 100% upload ke baad bhi duplicate grouping aur final confirmation baqi ho sakti hai. Speed recent upload cycle se estimate hoti hai. Dashboard ka live snapshot backend process ki memory mein hota hai, is liye process restart ya multiple instances mein temporarily missing ho sakta hai.

| Verification | Outcome |
|---|---|
| C++ agent | 8 test suites passed, including queue retry aur repeated offset rejection |
| Backend | 37 tests passed, TypeScript aur targeted ESLint checks passed |
| Frontend | 5 legacy aur 54 Vitest tests passed. Production build passed |
| UI progress | Component tests mein percentage, ETA, retry aur finalizing verify huay |
| Frontend lint | npm run lint script missing thi. Frontend lint verify nahi hua |
| Migration 007 | Local PostgreSQL 17 par function aur repeated batch test passed |
| Installed agent | Real Supabase REST par 5,005 records aur duplicate pair verified |
| Full-drive COPY | 147,180 records ka final database count verified |

**Testing ke dauran aaye errors.** SQLite payload ko wrong JSON type mein read karne ki error fix hui. Concurrent polling ki wajah se finalization HTTP 500 aaya, jise single polling aur offset guard se resolve kiya. Frontend ka ek large-folder test load mein timeout hua, phir single-worker run mein pass hua.

**Remaining verification.** Successful local run ke baad temporary PostgreSQL shutdown par do idle connection warnings aayi thin. Cleanup order update hua, lekin us change ke baad full scan repeat nahi hua. Real network disconnect, mid-upload machine reboot aur live dashboard ka manual browser review is run mein verify nahi huay.

## 06 / Cloud rollout aur handover
**Sab se important pending kaam.** Backend/.env mein SUPABASE_URL mojood tha. Direct PostgreSQL DATABASE_URL final check mein configured nahi tha. Is liye Supabase cloud par migration 007 apply nahi hui aur real cloud COPY performance verify nahi hui. Local COPY results ko production benchmark nahi samajhna chahiye.

| Priority | Action | Success check |
|---|---|---|
| P0 | Chat mein share hui secret key rotate karein aur backend secret update karein | Purani key revoke ho aur service healthy ho |
| P0 | Same project ka direct ya session-pooler PostgreSQL URL backend environment mein securely configure karein | TLS connection, correct project aur required database permissions verify hon |
| P1 | Optional REST bulk function ke liye migration 007 apply karein | Function service role ko available ho, anonymous access blocked ho |
| P1 | Backend restart karke comparable cloud test run karein | Actual cloud batch latency, errors, saved count aur duplicates record hon |
| P1 | Offline aur restart recovery test karein | Already confirmed records repeat na hon aur pending batches resume hon |
| P2 | Dashboard browser review aur frontend lint complete karein | Live percentage, ETA, stale state aur completion verify hon |

**Operational note.** Direct COPY aur migration 007 do alag database paths hain. COPY ke liye PostgreSQL URL chahiye. Migration 007 REST bulk function provide karti hai. Sirf migration apply karne se direct COPY enable nahi hoti.

### Implementation references
- Agent: agent/scanner/scanner_engine.cpp, agent/scanner/scan_manager.cpp, agent/reporting/upload_queue.cpp, agent/reporting/result_reporter.cpp, agent/network/api_client.cpp, agent/main.cpp
- Backend: Backend/src/modules/results/bulk.ts, result.service.ts, upload-progress.ts aur Backend/src/modules/jobs/job.controller.ts
- Dashboard: Frontend/src/components/UploadProgress.jsx, Dashboard.jsx, Frontend/src/lib/api.js aur Frontend/src/styles/product.css
- Database: Backend/supabase/migrations/007_save_scan_batch.sql aur Backend/scripts/apply-upload-migration.mjs
- Test harness: Backend/scripts/check-copy.mjs aur Backend/scripts/scan-live.mjs
- Evidence: agent/build/copy-live.log, copy-race.log, supabase-verify.log, stream-tests.log, backend-tests.log, ui-tests.log aur ui-build.log
- Release ZIP: Backend/assets/disklens-agent.zip. Installed build ka backup Windows LocalAppData mein DiskLens/backups/stream-20261226-153445 ke andar hai.
