-- Always one row: n is 0 the first time this buyer pays with this document.
SELECT COUNT(*) AS n FROM pix_customers WHERE owner_id = :owner AND document = :document
