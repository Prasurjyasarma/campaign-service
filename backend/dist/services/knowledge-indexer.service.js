function slugify(value) {
    return value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}
export function buildBrandKnowledgeChunks(profile) {
    const chunks = [];
    const brandId = profile.brandId;
    chunks.push({
        id: `${brandId}::brand_overview::main`,
        text: `${profile.brandName} supports ${profile.enabledCampaignTypes.join(' and ')} campaigns. Default turnaround is ${profile.defaults.in_store.turnaroundDays} days (in-store) / ${profile.defaults.ship_to_home.turnaroundDays} days (ship-to-home).`,
        metadata: {
            brandId,
            category: 'brand_overview',
            source: 'brand_profile',
            brandName: profile.brandName,
        },
    });
    for (const loc of profile.locations) {
        const hours = Object.entries(loc.openingHours)
            .map(([day, span]) => `${day}: ${span}`)
            .join(', ');
        chunks.push({
            id: `${brandId}::location::${slugify(loc.id || loc.name)}`,
            text: `${profile.brandName} location ${loc.name} (${loc.address ?? 'Chicago'}). Opening hours: ${hours || 'standard hours'}.`,
            metadata: {
                brandId,
                category: 'location',
                source: 'brand_profile',
                locationName: loc.name,
                locationId: loc.id,
            },
        });
    }
    for (const product of profile.products ?? []) {
        chunks.push({
            id: `${brandId}::product::${slugify(product.name)}`,
            text: `${profile.brandName} ship-to-home product: ${product.name} (value $${product.value}).`,
            metadata: {
                brandId,
                category: 'product',
                source: 'brand_profile',
                productName: product.name,
            },
        });
    }
    chunks.push({
        id: `${brandId}::creator_requirements::in_store`,
        text: `In-store campaigns for ${profile.brandName} require influencers or food bloggers to visit a physical location, with minimum $30 total compensation (cash + store credit).`,
        metadata: {
            brandId,
            category: 'creator_requirements',
            source: 'campaign_guidelines',
            campaignType: 'in_store',
        },
    });
    chunks.push({
        id: `${brandId}::creator_requirements::ship_to_home`,
        text: `Ship-to-home campaigns for ${profile.brandName} send products like ramen kits to UGC creators at home to film unboxing and tasting content.`,
        metadata: {
            brandId,
            category: 'creator_requirements',
            source: 'campaign_guidelines',
            campaignType: 'ship_to_home',
        },
    });
    return chunks;
}
export async function indexBrandProfile(vectorStore, profile) {
    const chunks = buildBrandKnowledgeChunks(profile);
    await vectorStore.upsertChunks(chunks);
    return chunks.length;
}
