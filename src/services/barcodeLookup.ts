import { ExternalProductLookupResult, ProductCategory } from '../types';

function inferCategory(rawCategories: string): ProductCategory {
  const lower = rawCategories.toLowerCase();
  if (
    lower.includes('medicine') ||
    lower.includes('pharma') ||
    lower.includes('health') ||
    lower.includes('medical') ||
    lower.includes('tablet') ||
    lower.includes('syrup')
  ) {
    return 'medical';
  }
  if (
    lower.includes('cloth') ||
    lower.includes('apparel') ||
    lower.includes('shirt') ||
    lower.includes('fashion') ||
    lower.includes('wear')
  ) {
    return 'clothing';
  }
  if (
    lower.includes('electronic') ||
    lower.includes('cable') ||
    lower.includes('charger') ||
    lower.includes('phone') ||
    lower.includes('computer')
  ) {
    return 'electronics';
  }
  if (
    lower.includes('stationery') ||
    lower.includes('notebook') ||
    lower.includes('pen') ||
    lower.includes('paper') ||
    lower.includes('office')
  ) {
    return 'stationery';
  }
  return 'grocery';
}

async function fetchWithTimeout(url: string, timeoutMs = 5000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'SmartBillingPro/1.0 (Android POS)',
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function lookupBarcodeOnline(
  barcode: string
): Promise<ExternalProductLookupResult> {
  const cleanCode = barcode.trim();
  if (!cleanCode) {
    return { found: false, source: 'none', barcode: cleanCode, name: '', category: 'grocery' };
  }

  try {
    const offRes = await fetchWithTimeout(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(cleanCode)}.json`,
      5000
    );
    if (offRes.ok) {
      const data = await offRes.json();
      if (data && data.status === 1 && data.product) {
        const p = data.product;
        const productName: string =
          p.product_name ||
          p.product_name_en ||
          p.generic_name ||
          p.brands ||
          '';
        if (productName.trim().length > 0) {
          const brandPrefix =
            p.brands && !productName.toLowerCase().includes(String(p.brands).toLowerCase())
              ? `${p.brands} `
              : '';
          return {
            found: true,
            source: 'openfoodfacts',
            barcode: cleanCode,
            name: `${brandPrefix}${productName}`.trim(),
            category: 'grocery',
            imageUri: p.image_front_small_url || p.image_url || null,
          };
        }
      }
    }
  } catch {
    // Offline or timeout
  }

  try {
    const upcRes = await fetchWithTimeout(
      `https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(cleanCode)}`,
      5000
    );
    if (upcRes.ok) {
      const data = await upcRes.json();
      if (data && data.code === 'OK' && Array.isArray(data.items) && data.items.length > 0) {
        const item = data.items[0];
        const title: string = item.title || item.description || '';
        if (title.trim().length > 0) {
          return {
            found: true,
            source: 'upcitemdb',
            barcode: cleanCode,
            name: title.trim(),
            category: inferCategory(item.category || ''),
            imageUri:
              Array.isArray(item.images) && item.images.length > 0
                ? item.images[0]
                : null,
          };
        }
      }
    }
  } catch {
    // Offline or timeout
  }

  return {
    found: false,
    source: 'none',
    barcode: cleanCode,
    name: '',
    category: 'grocery',
  };
}
