// Product ke variants dekh kar decide karta hai simple hai ya multi-variant
export function getEffectivePricing(product) {
  const variants = product.variants || [];

  const isSimpleProduct = variants.length === 1;

  if (variants.length === 0) {
    return { price: null, salePrice: null, stock: 0, isSimpleProduct: false, priceRange: null };
  }

  const defaultVariant = variants[0];

  return {
    price: Number(defaultVariant.price),
    salePrice: defaultVariant.discountedPrice ? Number(defaultVariant.discountedPrice) : null,
    stock: defaultVariant.stockQuantity,
    isSimpleProduct,
    priceRange: variants.length > 1
      ? {
          min: Math.min(...variants.map((v) => Number(v.discountedPrice ?? v.price))),
          max: Math.max(...variants.map((v) => Number(v.discountedPrice ?? v.price))),
        }
      : null,
  };
}