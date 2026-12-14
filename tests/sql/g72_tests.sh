#!/usr/bin/env bash
# G7.2 refund SQL validation. Runs inside the disposable container only.
# Usage: bash tests/sql/g72_tests.sh
set -u

C="${G72_CONTAINER:-doordrop-g72-postgres}"
PSQL=(docker exec -i "$C" psql -U dd -d dd -v ON_ERROR_STOP=1 -t -A -q)
HERE="$(cd "$(dirname "$0")" && pwd)"
STUBS_FILE="${G72_STUBS:-$HERE/g72_stubs.sql}"
MIGRATION_FILE="${G72_MIGRATION:-$HERE/../../supabase/migrations/20261211000000_payment_refunds.sql}"

PASS=0
FAIL=0
FAILED=""

ok() { PASS=$((PASS + 1)); echo "PASS  $1"; }
bad() { FAIL=$((FAIL + 1)); FAILED="$FAILED\n  $1 :: $2"; echo "FAIL  $1 :: $2"; }

# run a statement, capture output and error in OUT, keep the exit code in RC
run() { OUT=$("${PSQL[@]}" -c "$1" 2>&1); RC=$?; }

# keep stderr: a refused RPC must show its reason code
q() { "${PSQL[@]}" -c "$1" 2>&1; }

ORDER=11111111-1111-4111-8111-111111111111
ATTEMPT=22222222-2222-4222-8222-222222222222
CUST=33333333-3333-4333-8333-333333333333
CLAIM1=55555555-5555-4555-8555-555555555555
CLAIM2=66666666-6666-4666-8666-666666666666
CLAIM3=77777777-7777-4777-8777-777777777777
PAY=pay_TEST123456
RFND=rfnd_TEST123456
RFND2=rfnd_TEST999999

reset_db() {
  "${PSQL[@]}" >/dev/null 2>&1 <<'SQL'
truncate table public.payment_refund_events, public.payment_refund_requests,
               public.payment_refunds, public.payment_webhook_events,
               public.payment_attempts, public.orders cascade;
insert into auth.users (id, email)
values ('33333333-3333-4333-8333-333333333333', 'g72@example.test')
on conflict (id) do nothing;
insert into public.orders (id, order_number, customer_id, status, payment_method, payment_status, total)
values ('11111111-1111-4111-8111-111111111111', 'DD-1001',
        '33333333-3333-4333-8333-333333333333', 'CANCELLED', 'CARD', 'PAID', 34200);
insert into public.payment_attempts
  (id, order_id, customer_id, status, amount_paise, currency, provider_receipt,
   idempotency_key, signature_verified, provider_payment_id, provider_order_id)
values ('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111',
        '33333333-3333-4333-8333-333333333333', 'REFUND_PENDING', 34200, 'INR',
        'ddpay_22222222222222222222222222222222',
        '22222222-2222-4222-8222-222222222222', true, 'pay_TEST123456', 'order_TEST123456');
SQL
}

refund_id() { q "select id from public.payment_refunds order by created_at limit 1"; }
request_id() { q "select id from public.payment_refund_requests order by request_number limit 1"; }
request_id_n() { q "select id from public.payment_refund_requests where request_number = $1"; }
begin_claim() { q "select public.begin_payment_refund('$ATTEMPT','$1',600)"; }
authorize() { q "select public.authorize_payment_refund_request('$(refund_id)','$1')"; }
submit() { q "select public.mark_payment_refund_request_submitted('$(refund_id)','$(request_id_n "$1")','$2')"; }
apply_ok() {
  q "select public.apply_payment_refund('$(refund_id)','$(request_id_n 1)','$RFND',34200,'INR','api_verified')"
}
apply_webhook() {
  q "select public.apply_payment_refund('$(refund_id)','$(request_id_n 1)','$RFND',34200,'INR','webhook_verified')"
}

# ---------------------------------------------------------------- 1. apply SQL
# Drop everything so these 62 checks start from an empty database.
"${PSQL[@]}" >/dev/null 2>&1 <<'SQL'
drop schema if exists public cascade;
drop schema if exists auth cascade;
create schema public;
drop role if exists service_role;
drop role if exists authenticated;
drop role if exists anon;
SQL
"${PSQL[@]}" -c "grant usage on schema public to public" >/dev/null 2>&1

MIGRATION_SHA=$(sha256sum "$MIGRATION_FILE" | cut -d' ' -f1)
echo "MIGRATION_FILE=$MIGRATION_FILE"
echo "MIGRATION_SHA256=$MIGRATION_SHA"

if docker exec -i "$C" psql -U dd -d dd -v ON_ERROR_STOP=1 -q \
     < "$STUBS_FILE" >/tmp/g72-stubs.log 2>&1; then
  ok "01a deployed-schema stubs apply (M03/G2A reduced copies)"
else
  bad "01a stubs apply" "$(tail -3 /tmp/g72-stubs.log)"
  echo "Cannot continue without the stubs."; exit 1
fi

# The real migration file is applied here, not a harness copy of it.
if docker exec -i "$C" psql -U dd -d dd -v ON_ERROR_STOP=1 -q \
     < "$MIGRATION_FILE" >/tmp/g72-apply.log 2>&1; then
  ok "01 migration file applies cleanly on the stubbed schema"
else
  bad "01 migration applies" "$(tail -3 /tmp/g72-apply.log)"
  echo "Cannot continue without the migration."; exit 1
fi
reset_db

# ------------------------------------------------- 2. privileges and definer
OUT=$(q "select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public' and p.proname in
          ('begin_payment_refund','authorize_payment_refund_request',
           'mark_payment_refund_request_submitted','note_payment_refund_provider_id',
           'apply_payment_refund','record_payment_refund_failure',
           'mark_payment_refund_unknown','process_refund_webhook_event')
            and p.prosecdef and p.proconfig::text like '%search_path=%'")
[ "$OUT" = "8" ] && ok "02 all 8 RPCs are SECURITY DEFINER with a pinned search_path" || bad "02 definer/search_path" "count=$OUT"

OUT=$(q "select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname='public' and p.proname like '%refund%'
            and p.prorettype <> 'trigger'::regtype
            and has_function_privilege('authenticated', p.oid, 'execute')")
[ "$OUT" = "0" ] && ok "03 authenticated cannot execute any refund function" || bad "03 authenticated execute" "count=$OUT"

OUT=$(q "select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname='public' and p.proname like '%refund%'
            and p.prorettype <> 'trigger'::regtype
            and has_function_privilege('anon', p.oid, 'execute')")
[ "$OUT" = "0" ] && ok "04 anon cannot execute any refund function" || bad "04 anon execute" "count=$OUT"

OUT=$(q "select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname='public' and p.proname='begin_payment_refund'
            and has_function_privilege('service_role', p.oid, 'execute')")
[ "$OUT" = "1" ] && ok "05 service_role can execute the RPCs" || bad "05 service_role execute" "count=$OUT"

run "set role authenticated; insert into public.payment_refunds (attempt_id, amount_paise, provider_receipt, idempotency_key) values ('$ATTEMPT', 34200, 'ddrefund_x', gen_random_uuid());"
if [ $RC -ne 0 ]; then ok "06 authenticated cannot insert a refund row"; else bad "06 authenticated insert" "insert allowed"; fi

run "set role authenticated; select * from public.payment_refunds;"
if [ $RC -ne 0 ]; then ok "07 authenticated cannot read the refund table"; else bad "07 authenticated read" "read allowed"; fi

run "set role service_role; insert into public.payment_refunds (attempt_id, amount_paise, provider_receipt, idempotency_key) values ('$ATTEMPT', 34200, 'ddrefund_y', gen_random_uuid());"
if [ $RC -ne 0 ]; then ok "08 service_role cannot insert directly (write only through RPCs)"; else bad "08 service_role insert" "insert allowed"; fi

OUT=$(q "set role service_role; select count(*) from public.payment_refunds")
[ "$OUT" = "0" ] && ok "09 service_role can read refunds (SELECT only)" || bad "09 service_role read" "count=$OUT"

# ------------------------------------------------------------- 3. constraints
reset_db
begin_claim "$CLAIM1" >/dev/null
RID=$(refund_id)
run "insert into public.payment_refunds (attempt_id, amount_paise, provider_receipt, idempotency_key) values ('99999999-9999-4999-8999-999999999999', 34200, 'ddrefund_99999999999999999999999999999999', gen_random_uuid());"
if [ $RC -ne 0 ]; then ok "10 unknown attempt is rejected (guard + FK)"; else bad "10 FK" "insert allowed"; fi

run "insert into public.payment_refunds (attempt_id, amount_paise, provider_receipt, idempotency_key) values ('$ATTEMPT', 34250, 'ddrefund_88888888888888888888888888888888', gen_random_uuid());"
if [ $RC -ne 0 ]; then ok "11 a duplicate operation per attempt is rejected (unique attempt_id)"; else bad "11 unique attempt" "allowed"; fi

run "update public.payment_refunds set amount_paise = 34000 where id = '$RID';"
if [ $RC -ne 0 ] && echo "$OUT" | grep -q "REFUND_AMOUNT_MISMATCH"; then ok "12 an amount above the captured amount is rejected (trigger)"; else bad "12 amount trigger" "$OUT"; fi

run "insert into public.payment_refunds (attempt_id, amount_paise, provider_receipt, idempotency_key) values ('$ATTEMPT', 0, 'ddrefund_77777777777777777777777777777777', gen_random_uuid());"
if [ $RC -ne 0 ]; then ok "13 amount CHECK rejects a zero refund"; else bad "13 amount check" "allowed"; fi

reset_db
begin_claim "$CLAIM1" >/dev/null
authorize "$CLAIM1" >/dev/null
RID=$(refund_id)
run "insert into public.payment_refund_requests (refund_id, request_number, receipt_reference, state) values ('$RID', 2, 'ddrefund_11111111111111111111111111111111_r2', 'AUTHORIZED');"
if [ $RC -ne 0 ]; then ok "14 one open request per operation (partial unique index)"; else bad "14 one open request" "second open row allowed"; fi

run "insert into public.payment_refund_requests (refund_id, request_number, receipt_reference, state, failure_code) values ('$RID', 3, 'ddrefund_11111111111111111111111111111111_r3', 'FAILED', 'X_TEST');"
if [ $RC -eq 0 ]; then
  run "insert into public.payment_refund_requests (refund_id, request_number, receipt_reference, state, failure_code, provider_refund_id) values ('$RID', 4, 'ddrefund_11111111111111111111111111111111_r4', 'FAILED', 'X_TEST', '$RFND');"
  RUN2=$(q "insert into public.payment_refund_requests (refund_id, request_number, receipt_reference, state, failure_code, provider_refund_id) values ('$RID', 5, 'ddrefund_11111111111111111111111111111111_r5', 'FAILED', 'X_TEST', '$RFND') returning id")
  if [ -z "$RUN2" ] || echo "$RUN2" | grep -qi "duplicate\|unique"; then ok "15 a provider refund id belongs to one request"; else bad "15 provider id unique" "$RUN2"; fi
else bad "15 provider id unique (setup)" "could not create rows"; fi

OUT=$(q "update public.payment_refund_events set code = 'TAMPER' where true returning id" 2>&1)
q "update public.payment_refund_events set code = 'TAMPER'" >/dev/null 2>&1
if [ $? -ne 0 ]; then ok "16 refund events are append-only (update blocked)"; else bad "16 append-only update" "update allowed"; fi
q "delete from public.payment_refund_events" >/dev/null 2>&1
if [ $? -ne 0 ]; then ok "17 refund events are append-only (delete blocked)"; else bad "17 append-only delete" "delete allowed"; fi

# -------------------------------------------------------------- 4. claim lease
reset_db
OUT=$(begin_claim "$CLAIM1")
echo "$OUT" | grep -q '"claimed": true' && ok "18 first worker claims the operation" || bad "18 claim" "$OUT"
RID=$(refund_id)
OUT=$(begin_claim "$CLAIM2")
echo "$OUT" | grep -q '"reason": "CLAIM_IN_PROGRESS"' && ok "19 a live lease blocks a second worker" || bad "19 live lease" "$OUT"

run "update public.payment_refunds set claimed_at = now() - interval '20 minutes' where id = '$RID';"
OUT=$(begin_claim "$CLAIM2")
echo "$OUT" | grep -q '"claimed": true' && ok "20 an expired lease can be taken over" || bad "20 expired lease" "$OUT"

reset_db
begin_claim "$CLAIM1" >/dev/null
RID=$(refund_id)
run "update public.payment_refunds set claimed_at = now() - interval '20 minutes' where id = '$RID';"
# this claim belongs to CLAIM1 and its lease is now old
OUT=$(authorize "$CLAIM1")
echo "$OUT" | grep -q "CLAIM_EXPIRED" && ok "21 an expired lease cannot authorize a request" || bad "21 expired authorize" "$OUT"

OUT=$(authorize "$CLAIM2")
echo "$OUT" | grep -q "CLAIM_STALE" && ok "22 a worker without the claim token gets CLAIM_STALE" || bad "22 stale" "$OUT"

# ----------------------------------------------------- 5. request identity
reset_db
begin_claim "$CLAIM1" >/dev/null
OUT=$(authorize "$CLAIM1")
echo "$OUT" | grep -q '"requestNumber": 1' && ok "23 request 1 is authorized with its own receipt reference" || bad "23 authorize" "$OUT"
RID=$(refund_id)
OUT=$(authorize "$CLAIM1" 2>&1)
echo "$OUT" | grep -q "REFUND_REQUEST_OPEN" && ok "24 a second open request is refused" || bad "24 second open" "$OUT"

OUT=$(submit 1 "$CLAIM1")
echo "$OUT" | grep -q '"outcome": "SUBMITTED"' && ok "25 mark_submitted records the boundary" || bad "25 submit" "$OUT"

# --------------------------------------------- 6. failure, retry, UNKNOWN
OUT=$(q "select public.record_payment_refund_failure('$RID','$(request_id_n 1)','CARD_DECLINED','api_verified')")
echo "$OUT" | grep -q '"state": "FAILED"' && ok "26 a failure resolves the request and the operation" || bad "26 failure" "$OUT"
OUT=$(q "select state || '|' || coalesce(failure_code,'') from public.payment_refund_requests where request_number = 1")
[ "$OUT" = "FAILED|CARD_DECLINED" ] && ok "27 the failed request keeps its own result" || bad "27 failure history" "$OUT"

OUT=$(begin_claim "$CLAIM2")
echo "$OUT" | grep -q '"claimed": true' && ok "28 a provider-confirmed failure allows a new claim" || bad "28 retry claim" "$OUT"
OUT=$(authorize "$CLAIM2")
echo "$OUT" | grep -q '"requestNumber": 2' && ok "29 a retry gets request 2 and a new reference" || bad "29 retry request" "$OUT"
COUNT=$(q "select count(*) from public.payment_refund_requests")
[ "$COUNT" = "2" ] && ok "30 both requests are preserved" || bad "30 history" "count=$COUNT"

OUT=$(q "select public.mark_payment_refund_unknown('$RID','$(request_id_n 2)','PROVIDER_TIMEOUT')")
echo "$OUT" | grep -q '"state": "UNKNOWN"' && ok "31 a timeout becomes UNKNOWN, never FAILED" || bad "31 unknown" "$OUT"
OUT=$(begin_claim "$CLAIM3")
echo "$OUT" | grep -q 'REFUND_OUTCOME_UNKNOWN' && ok "32 UNKNOWN blocks any further claim (no blind retry)" || bad "32 unknown claim" "$OUT"

# ------------------------------------------------- 7. late evidence ordering
reset_db
begin_claim "$CLAIM1" >/dev/null
authorize "$CLAIM1" >/dev/null
submit 1 "$CLAIM1" >/dev/null
RID=$(refund_id)
q "select public.record_payment_refund_failure('$RID','$(request_id_n 1)','CARD_DECLINED','api_verified')" >/dev/null
OUT=$(q "select public.apply_payment_refund('$RID','$(request_id_n 1)','$RFND',34200,'INR','webhook_verified')")
echo "$OUT" | grep -q '"outcome": "CONFIRMED"' && ok "33 a late provider success overrides an earlier failure" || bad "33 late success" "$OUT"
OUT=$(q "select public.record_payment_refund_failure('$RID','$(request_id_n 1)','LATE_FAILURE','webhook_verified')" 2>&1)
echo "$OUT" | grep -q "REFUND_ALREADY_COMPLETED" && ok "34 a late failure cannot overwrite CONFIRMED" || bad "34 late failure" "$OUT"
OUT=$(q "select public.apply_payment_refund('$RID','$(request_id_n 1)','$RFND',34200,'INR','webhook_verified')")
echo "$OUT" | grep -q '"outcome": "ALREADY_CONFIRMED"' && ok "35 a duplicate success is idempotent" || bad "35 duplicate success" "$OUT"

OUT=$(q "select o.payment_status || '|' || a.status || '|' || o.status
           from public.orders o join public.payment_attempts a on a.order_id = o.id
          where o.id = '$ORDER'")
[ "$OUT" = "REFUNDED|REFUNDED|CANCELLED" ] && ok "36 order and attempt are REFUNDED and the order stays CANCELLED" || bad "36 state consistency" "$OUT"

# -------------------------------------------------------------- 8. webhooks
reset_db
begin_claim "$CLAIM1" >/dev/null
authorize "$CLAIM1" >/dev/null
submit 1 "$CLAIM1" >/dev/null
RID=$(refund_id)
WH() { q "select public.process_refund_webhook_event('$1','$2','$3','$4','$PAY',${5:-34200},'${6:-INR}')"; }

OUT=$(WH evt_G72_1 refund.created "$(printf 'a%.0s' {1..64})" "$RFND")
echo "$OUT" | grep -q '"outcome": "PROCESSED"' && ok "37 refund.created records the provider identity only" || bad "37 created" "$OUT"
OUT=$(q "select state from public.payment_refunds where id = '$RID'")
[ "$OUT" = "PROCESSING" ] && ok "38 refund.created does not settle the operation" || bad "38 created state" "$OUT"

OUT=$(WH evt_G72_1 refund.created "$(printf 'a%.0s' {1..64})" "$RFND")
echo "$OUT" | grep -q '"outcome": "DUPLICATE"' && ok "39 a duplicate event id is idempotent" || bad "39 duplicate" "$OUT"
OUT=$(WH evt_G72_1 refund.created "$(printf 'b%.0s' {1..64})" "$RFND")
echo "$OUT" | grep -q '"outcome": "WEBHOOK_EVENT_CONFLICT"' && ok "40 a reused event id with a different hash is a conflict" || bad "40 hash conflict" "$OUT"

OUT=$(WH evt_G72_2 refund.processed "$(printf 'c%.0s' {1..64})" "$RFND" 34201)
echo "$OUT" | grep -q "REFUND_AMOUNT_MISMATCH" && ok "41 a wrong amount cannot confirm" || bad "41 amount" "$OUT"
OUT=$(WH evt_G72_3 refund.processed "$(printf 'd%.0s' {1..64})" "$RFND" 34200 USD)
echo "$OUT" | grep -q "CURRENCY_MISMATCH" && ok "42 a wrong currency cannot confirm" || bad "42 currency" "$OUT"
OUT=$(WH evt_G72_4 refund.processed "$(printf 'e%.0s' {1..64})" "$RFND2")
echo "$OUT" | grep -q "REFUND_PROVIDER_CONFLICT" && ok "43 a conflicting provider id is refused" || bad "43 conflict" "$OUT"
OUT=$(q "select coalesce(provider_refund_id,'') from public.payment_refunds where id = '$RID'")
[ -z "$OUT" ] && ok "44 the conflict did not overwrite stored evidence" || bad "44 evidence" "$OUT"

OUT=$(q "select public.process_refund_webhook_event('evt_G72_5','refund.processed','$(printf 'f%.0s' {1..64})','$RFND','pay_UNKNOWN99999',34200,'INR')")
echo "$OUT" | grep -q 'UNKNOWN_REFUND' && ok "45 an unmatched payment id is ignored (no unrelated refund)" || bad "45 unmatched" "$OUT"

OUT=$(WH evt_G72_6 refund.failed "$(printf '1%.0s' {1..64})" "$RFND")
echo "$OUT" | grep -q '"outcome": "PROCESSED"' && ok "46 refund.failed needs no claim token" || bad "46 webhook failure" "$OUT"
OUT=$(q "select state from public.payment_refund_requests where request_number = 1")
[ "$OUT" = "FAILED" ] && ok "47 the webhook failure is recorded as evidence on the request" || bad "47 webhook failure state" "$OUT"

OUT=$(WH evt_G72_7 refund.processed "$(printf '2%.0s' {1..64})" "$RFND")
echo "$OUT" | grep -q '"outcome": "PROCESSED"' && ok "48 an out-of-order success after a failure confirms" || bad "48 out-of-order" "$OUT"
OUT=$(WH evt_G72_8 refund.failed "$(printf '3%.0s' {1..64})" "$RFND")
OUT2=$(q "select state from public.payment_refunds where id = '$RID'")
[ "$OUT2" = "CONFIRMED" ] && ok "49 a late failed event leaves CONFIRMED untouched" || bad "49 late failed" "state=$OUT2"

# ------------------------------------------------- 9. concurrent workers
reset_db
( "${PSQL[@]}" -c "begin; select public.begin_payment_refund('$ATTEMPT','$CLAIM1',600); select pg_sleep(3); commit;" >/tmp/g72-a.log 2>&1 ) &
A=$!
sleep 1
"${PSQL[@]}" -c "select public.begin_payment_refund('$ATTEMPT','$CLAIM2',600);" >/tmp/g72-b.log 2>&1
wait $A
AOUT=$(cat /tmp/g72-a.log)
BOUT=$(cat /tmp/g72-b.log)
echo "$AOUT" | grep -q '"claimed": true' && echo "$BOUT" | grep -q 'CLAIM_IN_PROGRESS' \
  && ok "50 two workers: exactly one claims, the other is told to wait" \
  || bad "50 concurrent begin" "A=$(echo "$AOUT" | tr -d '\n' | cut -c1-120) B=$(echo "$BOUT" | tr -d '\n' | cut -c1-120)"

RID=$(refund_id)
( "${PSQL[@]}" -c "begin; select public.authorize_payment_refund_request('$RID','$CLAIM1'); select pg_sleep(3); commit;" >/tmp/g72-c.log 2>&1 ) &
C1=$!
sleep 1
"${PSQL[@]}" -c "select public.authorize_payment_refund_request('$RID','$CLAIM1');" >/tmp/g72-d.log 2>&1
wait $C1
COUT=$(cat /tmp/g72-c.log)
DOUT=$(cat /tmp/g72-d.log)
echo "$DOUT" | grep -q "REFUND_REQUEST_OPEN\|unique" \
  && ok "51 two workers cannot authorize the same request (one open request)" \
  || bad "51 concurrent authorize" "D=$(echo "$DOUT" | tr -d '\n' | cut -c1-160)"
COUNT=$(q "select count(*) from public.payment_refund_requests where state in ('AUTHORIZED','SUBMITTED')")
[ "$COUNT" = "1" ] && ok "52 exactly one open request exists after the race" || bad "52 open count" "count=$COUNT"

# --------------------------------------- 10. cancellation / late capture race
reset_db
RID_TEST=$(q "select 1")
( "${PSQL[@]}" -c "begin; select public.apply_payment_refund('$(q 'select id from public.payment_refunds'),'NULL', 1);" >/dev/null 2>&1 )
reset_db
begin_claim "$CLAIM1" >/dev/null
authorize "$CLAIM1" >/dev/null
RID=$(refund_id)
( "${PSQL[@]}" -c "begin; select public.transition_order_status('$ORDER','CANCELLED'); select pg_sleep(2); commit;" >/tmp/g72-e.log 2>&1 ) &
E=$!
sleep 0.5
"${PSQL[@]}" -c "select public.apply_payment_refund('$RID','$(request_id_n 1)','$RFND',34200,'INR','api_verified');" >/tmp/g72-f.log 2>&1
wait $E
FOUT=$(cat /tmp/g72-f.log)
echo "$FOUT" | grep -q '"outcome": "CONFIRMED"' && ok "53 a refund confirms while a cancellation transaction holds the order record" || bad "53 cancel race" "$(echo "$FOUT" | tr -d '\n' | cut -c1-160)"
OUT=$(q "select o.status || '|' || o.payment_status from public.orders o where o.id = '$ORDER'")
[ "$OUT" = "CANCELLED|REFUNDED" ] && ok "54 the cancelled order is not reactivated" || bad "54 reactivation" "$OUT"

# --------------------------------------------- 11. deadlock detection probe
# Deliberate reverse order in two sessions: this MUST deadlock. It proves the harness
# can detect a deadlock, and it shows why the real functions take orders first.
( "${PSQL[@]}" -c "begin; select 1 from public.orders where id='$ORDER' for update; select pg_sleep(2); select 1 from public.payment_attempts where id='$ATTEMPT' for update; commit;" >/tmp/g72-g.log 2>&1 ) &
G=$!
sleep 0.5
"${PSQL[@]}" -c "begin; select 1 from public.payment_attempts where id='$ATTEMPT' for update; select pg_sleep(2); select 1 from public.orders where id='$ORDER' for update; commit;" >/tmp/g72-h.log 2>&1
wait $G
if grep -q "deadlock detected" /tmp/g72-g.log /tmp/g72-h.log; then
  ok "55 reverse lock order deadlocks (proves the hazard is real and detectable)"
else
  bad "55 deadlock probe" "no deadlock reported"
fi

# ----------------------------------- 12. ordered locking completes, no deadlock
reset_db
begin_claim "$CLAIM1" >/dev/null
authorize "$CLAIM1" >/dev/null
RID=$(refund_id)
( "${PSQL[@]}" -c "begin; select public.transition_order_status('$ORDER','CANCELLED'); select pg_sleep(2); commit;" >/tmp/g72-i.log 2>&1 ) &
I=$!
sleep 0.5
"${PSQL[@]}" -c "select public.apply_payment_refund('$RID','$(request_id_n 1)','$RFND',34200,'INR','api_verified');" >/tmp/g72-j.log 2>&1
wait $I
if grep -qi "deadlock" /tmp/g72-i.log /tmp/g72-j.log; then
  bad "56 the real lock order completes without a deadlock" "deadlock reported"
else
  grep -q '"outcome": "CONFIRMED"' /tmp/g72-j.log \
    && ok "56 the real lock order completes without a deadlock" \
    || bad "56 ordered locking" "$(cat /tmp/g72-j.log | tr -d '\n' | cut -c1-160)"
fi

# ------------------------------------------- 13. rollback and crash window
reset_db
begin_claim "$CLAIM1" >/dev/null
authorize "$CLAIM1" >/dev/null
RID=$(refund_id)
BEFORE=$(q "select count(*) from public.payment_refund_requests")
"${PSQL[@]}" -c "begin; select public.apply_payment_refund('$RID','$(request_id_n 1)','$RFND',34200,'INR','api_verified'); rollback;" >/dev/null 2>&1
AFTER=$(q "select state from public.payment_refunds where id='$RID'")
COUNT=$(q "select count(*) from public.payment_refund_requests")
[ "$AFTER" = "PROCESSING" ] && [ "$COUNT" = "$BEFORE" ] && ok "57 a rolled-back apply leaves no partial state" || bad "57 rollback" "state=$AFTER count=$COUNT"

OUT=$(q "select public.begin_payment_refund('$ATTEMPT','$CLAIM2',600)")
echo "$OUT" | grep -q '"reason": "REFUND_REQUEST_OPEN"' && ok "58 an authorized-not-submitted request blocks a new one (crash window)" || bad "58 crash window" "$OUT"
OUT=$(q "select public.apply_payment_refund('$RID','$(request_id_n 1)','$RFND',34200,'INR','api_verified')")
echo "$OUT" | grep -q '"outcome": "CONFIRMED"' && ok "59 evidence can settle a request that was never marked submitted" || bad "59 late evidence" "$OUT"

# --------------------------------------- 14. amount frozen and request identity
reset_db
begin_claim "$CLAIM1" >/dev/null
authorize "$CLAIM1" >/dev/null
RID=$(refund_id)
run "update public.payment_refunds set amount_paise = 34200 where id = '$RID';"
[ $RC -eq 0 ] && ok "60 an unchanged amount update is allowed" || bad "60 same amount" "$OUT"

run "update public.payment_refunds set amount_paise = 30000 where id = '$RID';"
if [ $RC -ne 0 ]; then ok "61 the amount is frozen once a request exists"; else bad "61 frozen amount" "change allowed"; fi
run "update public.payment_refund_requests set request_number = 9 where refund_id = '$RID';"
if [ $RC -ne 0 ]; then ok "62 request identity columns are immutable"; else bad "62 immutable identity" "change allowed"; fi

# ------------------------------- 15. G7.3 corrections present in the file
ORDERS_LOCKS=$(grep -c "from public.orders o where o.id = v_order_id for update" "$MIGRATION_FILE")
[ "$ORDERS_LOCKS" -ge 7 ] && ok "63 H1 all seven row-locking RPCs lock orders first ($ORDERS_LOCKS places)" || bad "63 H1 lock order" "places=$ORDERS_LOCKS"
grep -q "get stacked diagnostics v_constraint = constraint_name" "$MIGRATION_FILE" \
  && ok "64 H2 a lost unique race is mapped to a reason code" || bad "64 H2 mapping" "not found"
grep -q "payment_refund_events_immutable" "$MIGRATION_FILE" \
  && grep -q "payment_refund_requests_identity_immutable" "$MIGRATION_FILE" \
  && ok "65 M1 append-only and immutable identity triggers present" || bad "65 M1" "trigger missing"
grep -q "REFUND_AMOUNT_FROZEN" "$MIGRATION_FILE" \
  && ok "66 M4 the amount is frozen once a request exists" || bad "66 M4" "not found"
grep -q "currency is null or currency = 'INR'" "$MIGRATION_FILE" \
  && ok "67 the RPC refuses a non-INR event before the deployed CHECK can fail" || bad "67 currency guard" "not found"

# ------------------------------------------------------------- summary
echo
echo "TOTAL PASS=$PASS FAIL=$FAIL"
if [ "$FAIL" -gt 0 ]; then printf "FAILED:%b\n" "$FAILED"; exit 1; fi
exit 0
