// /robots.txt (via rewrite in vercel.json)
const base = req => (String(req.headers["x-forwarded-proto"] || "https").split(",")[0] + "://" + req.headers.host);
module.exports = (req, res) => {
  res.setHeader('content-type', 'text/plain; charset=utf-8');
  res.setHeader('cache-control', 'public, max-age=3600');
  res.end('User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /diagnosi.html\n\nSitemap: ' + base(req) + '/sitemap.xml\n');
};
