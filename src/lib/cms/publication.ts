export function blogPublicPredicate(alias: string) {
  return `${alias}.status = 'publie'
    AND ${alias}.reviewed_by_actor_id IS NOT NULL
    AND ${alias}.reviewer_name IS NOT NULL
    AND ${alias}.reviewed_at IS NOT NULL
    AND (lower(${alias}.title || ' ' || ${alias}.description || ' ' || ${alias}.content_blocks) NOT LIKE '%injection%'
      OR (${alias}.clinical_safety_reviewed_by_actor_id IS NOT NULL
        AND ${alias}.clinical_safety_reviewed_at IS NOT NULL))`;
}

export function interventionPublicPredicate(alias: string) {
  return `${alias}.status = 'publie'
    AND ${alias}.reviewed_by_actor_id IS NOT NULL
    AND ${alias}.reviewer_name IS NOT NULL
    AND ${alias}.reviewed_at IS NOT NULL
    AND (
      ${alias}.category <> 'medecine-esthetique'
      OR (${alias}.clinical_safety_reviewed_by_actor_id IS NOT NULL
        AND ${alias}.clinical_safety_reviewed_at IS NOT NULL)
      OR (
        ${alias}.slug NOT IN ('injection-acide-hyaluronique', 'injection-toxine-botulique', 'skinbooster', 'mesotherapie')
        AND lower(${alias}.slug || ' ' || ${alias}.title || ' ' || ${alias}.description || ' ' ||
          ${alias}.body_md || ' ' || coalesce(${alias}.content_blocks, '') || ' ' ||
          coalesce(${alias}.seo_page_data, '')) NOT LIKE '%injection%'
      )
    )`;
}
