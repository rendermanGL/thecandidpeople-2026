const fs = require('node:fs');
const path = require('node:path');
const { jpegSize } = require('./imgmeta');

const SITE = {
  url: (process.env.SITE_URL || 'http://localhost:3000').replace(/\/$/, ''),
  name: 'The Candid People',
  tagline: 'Honest, unposed photography for the moments that matter.',
  description: 'The Candid People — maternity, newborn, family, kids, cake smash and food photography. Candid stories, beautifully told.',
  email: 'pt1312@gmail.com',
  instagram: 'https://instagram.com/thecandidpeople',
  facebook: 'https://facebook.com/thecandidpeople',
  brand: '#B06A4A'
};

// Order = order of groups on the landing page (Families first)
const CATEGORIES = [
  { slug: 'family',      label: 'Families',      blurb: 'The people you call home.',                 cover: 'family-08.jpg' },
  { slug: 'maternity',   label: 'Maternity',     blurb: 'The quiet magic of waiting.',               cover: 'maternity-03.jpg' },
  { slug: 'newborn',     label: 'Newborn',       blurb: 'Tiny details, brand new days.',             cover: 'newborn-01.jpg' },
  { slug: 'babies-kids', label: 'Babies & Kids', blurb: 'Milestones, mischief and wonder.',          cover: 'babies-kids-06.jpg' },
  { slug: 'cake-smash',  label: 'Cake Smash',    blurb: 'First birthdays, gloriously messy.',        cover: 'cake-smash-01.jpg' },
  { slug: 'food',        label: 'Food',          blurb: 'Craft and flavour, styled to be savoured.', cover: 'food-32.jpg' }
];

// Gallery images with aspect ratios (read once from thumbs, cached)
const imagesDir = path.join(__dirname, '..', 'public', 'images');
const cache = {};
function galleryImages(slug) {
  if (!cache[slug]) {
    try {
      cache[slug] = fs.readdirSync(path.join(imagesDir, slug, 'thumb'))
        .filter(f => /\.jpe?g$/i.test(f)).sort()
        .map(f => {
          const dim = jpegSize(path.join(imagesDir, slug, 'thumb', f)) || { w: 3, h: 2 };
          return { file: f, w: dim.w, h: dim.h, ar: dim.w / dim.h };
        });
    } catch { cache[slug] = []; }
  }
  return cache[slug];
}

// Images visible on the public site (admin can hide photos from the Portfolio tab)
function visibleImages(slug) {
  const { db } = require('./db'); // lazy to avoid circular require
  const hidden = new Set(
    db.prepare('SELECT file FROM hidden_photos WHERE category=?').all(slug).map(r => r.file)
  );
  return galleryImages(slug).filter(im => !hidden.has(im.file));
}

module.exports = { SITE, CATEGORIES, galleryImages, visibleImages };

