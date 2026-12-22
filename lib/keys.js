const P = `shaktitools:${process.env.NODE_ENV || "dev"}`;

const SECTIONS = ["recent", "featured", "trending", "topRated", "popular", "combo"];

export const keys = {
  product: (slug) => `${P}:product:${slug}`,
  productList: (q) => `${P}:products:list:${q}`,
  listVersion: `${P}:products:version`,
  
  section: (name) => `${P}:products:section:${name}`,
  allSections: () => SECTIONS.map((s) => `${P}:products:section:${s}`),
  banners: () => `${P}:banners:active`,
  storeSettings: () => `${P}:settings:store`,

};