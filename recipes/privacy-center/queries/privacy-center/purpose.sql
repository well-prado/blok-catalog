-- Always one row: termsVersion is null when the app does not ask consent for that purpose.
SELECT (SELECT terms_version FROM privacy_center_purposes WHERE purpose = :purpose) AS "termsVersion"
