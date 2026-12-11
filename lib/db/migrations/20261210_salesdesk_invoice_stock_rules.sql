BEGIN;

UPDATE public.knowledge_base_articles
SET content = replace(
      content,
      'Stock requirements on deals are planning quantities only. They do not deduct on-hand stock; any physical stock deduction belongs to a later, separate invoice or delivery transaction.',
      'Stock requirements on deals are planning quantities only and do not deduct on-hand stock. The Invoice pipeline stage is a quote awaiting a decision, not a formal invoice, and does not deduct stock. The business stock-deduction trigger is issuing the formal customer invoice. SalesDesk currently records stock requirements only; posting an invoice stock deduction is not implemented yet.'
    ),
    updated_at = now()
WHERE title = 'Using SalesDesk CRM'
  AND content LIKE '%any physical stock deduction belongs to a later, separate invoice or delivery transaction%';

COMMIT;
