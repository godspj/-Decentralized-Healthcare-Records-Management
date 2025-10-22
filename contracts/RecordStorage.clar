(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-PATIENT-ID u101)
(define-constant ERR-INVALID-RECORD-ID u102)
(define-constant ERR-INVALID-DATA u103)
(define-constant ERR-RECORD-LIMIT-EXCEEDED u104)
(define-constant ERR-INVALID-TIMESTAMP u105)
(define-constant ERR-INVALID-HASH u106)
(define-constant ERR-AUTHORITY-NOT-VERIFIED u107)
(define-constant ERR-INVALID-RECORD-COUNT u108)
(define-constant ERR-INVALID-DESCRIPTION u109)
(define-constant ERR-INVALID-KEY u110)

(define-data-var next-record-id uint u0)
(define-data-var max-records-per-patient uint u100)
(define-data-var authority-contract (optional principal) none)

(define-map patient-records
  { patient-id: principal }
  { records: (list 100 { record-id: uint, description: (string-utf8 100), encrypted-data: (string-utf8 256), data-hash: (string-utf8 64), timestamp: uint }) })

(define-map record-metadata
  { record-id: uint }
  { patient-id: principal, timestamp: uint, updater: principal })

(define-read-only (get-records (patient-id principal))
  (default-to { records: (list ) } (map-get? patient-records { patient-id: patient-id }))
)

(define-read-only (get-record-metadata (record-id uint))
  (map-get? record-metadata { record-id: record-id })
)

(define-read-only (get-record-count)
  (ok (var-get next-record-id))
)

(define-private (validate-patient-id (patient-id principal))
  (if (not (is-eq patient-id 'SP000000000000000000002Q6VF78))
      (ok true)
      (err ERR-INVALID-PATIENT-ID))
)

(define-private (validate-description (description (string-utf8 100)))
  (if (and (> (len description) u0) (<= (len description) u100))
      (ok true)
      (err ERR-INVALID-DESCRIPTION))
)

(define-private (validate-encrypted-data (data (string-utf8 256)))
  (if (and (> (len data) u0) (<= (len data) u256))
      (ok true)
      (err ERR-INVALID-DATA))
)

(define-private (validate-data-hash (hash (string-utf8 64)))
  (if (and (> (len hash) u0) (<= (len hash) u64))
      (ok true)
      (err ERR-INVALID-HASH))
)

(define-private (validate-timestamp (ts uint))
  (if (>= ts block-height)
      (ok true)
      (err ERR-INVALID-TIMESTAMP))
)

(define-private (validate-record-count (records (list 100 { record-id: uint, description: (string-utf8 100), encrypted-data: (string-utf8 256), data-hash: (string-utf8 64), timestamp: uint })))
  (if (< (len records) (var-get max-records-per-patient))
      (ok true)
      (err ERR-RECORD-LIMIT-EXCEEDED))
)

(define-public (set-authority-contract (contract-principal principal))
  (begin
    (try! (validate-patient-id contract-principal))
    (asserts! (is-none (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set authority-contract (some contract-principal))
    (ok true)
  )
)

(define-public (set-max-records (new-max uint))
  (begin
    (asserts! (> new-max u0) (err ERR-INVALID-RECORD-COUNT))
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set max-records-per-patient new-max)
    (ok true)
  )
)

(define-public (add-record (patient-id principal) (description (string-utf8 100)) (encrypted-data (string-utf8 256)) (data-hash (string-utf8 64)))
  (let (
        (current-records (get records (get-records patient-id)))
        (new-record-id (var-get next-record-id))
        (authority (var-get authority-contract))
      )
    (asserts! (is-some authority) (err ERR-AUTHORITY-NOT-VERIFIED))
    (asserts! (is-eq tx-sender patient-id) (err ERR-NOT-AUTHORIZED))
    (try! (validate-patient-id patient-id))
    (try! (validate-description description))
    (try! (validate-encrypted-data encrypted-data))
    (try! (validate-data-hash data-hash))
    (try! (validate-record-count current-records))
    (map-set patient-records { patient-id: patient-id }
      {
        records: (unwrap! (as-max-len? (append current-records
          { record-id: new-record-id, description: description, encrypted-data: encrypted-data, data-hash: data-hash, timestamp: block-height }) u100)
          (err ERR-RECORD-LIMIT-EXCEEDED))
      }
    )
    (map-set record-metadata { record-id: new-record-id }
      { patient-id: patient-id, timestamp: block-height, updater: tx-sender })
    (var-set next-record-id (+ new-record-id u1))
    (print { event: "record-added", record-id: new-record-id, patient-id: patient-id })
    (ok new-record-id)
  )
)

(define-public (update-record (record-id uint) (description (string-utf8 100)) (encrypted-data (string-utf8 256)) (data-hash (string-utf8 64)))
  (let (
        (metadata (map-get? record-metadata { record-id: record-id }))
        (patient-id (unwrap! (get patient-id metadata) (err ERR-INVALID-RECORD-ID)))
        (current-records (get records (get-records patient-id)))
      )
    (asserts! (is-eq tx-sender patient-id) (err ERR-NOT-AUTHORIZED))
    (try! (validate-description description))
    (try! (validate-encrypted-data encrypted-data))
    (try! (validate-data-hash data-hash))
    (map-set patient-records { patient-id: patient-id }
      {
        records: (unwrap! (as-max-len? (map (lambda (record)
          (if (is-eq (get record-id record) record-id)
              { record-id: record-id, description: description, encrypted-data: encrypted-data, data-hash: data-hash, timestamp: block-height }
              record)) current-records) u100)
          (err ERR-RECORD-LIMIT-EXCEEDED))
      }
    )
    (map-set record-metadata { record-id: record-id }
      { patient-id: patient-id, timestamp: block-height, updater: tx-sender })
    (print { event: "record-updated", record-id: record-id, patient-id: patient-id })
    (ok true)
  )
)