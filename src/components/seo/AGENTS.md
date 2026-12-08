# SEO metadata

- Resolve share images with metadataUrls so all image tags contain absolute HTTPS URLs, including database paths without a leading slash.
- Resolve page canonicals and og:url with metadataUrls to preserve the primary storefront host and the individual page path.
- Use website or article for og:type; retain Product structured data separately for product facts.
- Mark static fallback social tags with data-rh so Helmet replaces them rather than adding competing page tags; keep the static fallback for non-JavaScript crawlers.

- Keep the Apple Messages MP4 tags in the static HTML head, using the primary storefront origin and CDN asset pointer; leave a sized still image for other share clients.
