// /sitemap.xml (via rewrite in vercel.json)
const base = req => (String(req.headers["x-forwarded-proto"] || "https").split(",")[0] + "://" + req.headers.host);
module.exports = (req, res) => {
  const b = base(req), today = new Date().toISOString().slice(0, 10);
  const urls = [['/', '1.0'], ['/privacy.html', '0.3'], ['/termini.html', '0.3']];
  res.setHeader('content-type', 'application/xml; charset=utf-8');
  res.setHeader('cache-control', 'public, max-age=3600');
  res.end('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map(([u, p]) => '  <url><loc>' + b + u + '</loc><lastmod>' + today + '</lastmod><priority>' + p + '</priority></url>').join('\n') + '\n</urlset>\n');
};
