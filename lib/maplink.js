// Parses Google Maps / Apple Maps / Raw Coordinates for Tesla Navigation
function parseMapLink(rawInput) {
  const text = String(rawInput || '').trim();
  const coordMatch = text.match(/(-?\d{1,2}\.\d{3,}),\s*(-?\d{1,3}\.\d{3,})/);
  if (coordMatch) {
    return {
      type: 'coordinates',
      lat: parseFloat(coordMatch[1]),
      lng: parseFloat(coordMatch[2]),
      label: 'გაგზავნილი კოორდინატები',
      raw: text
    };
  }
  return {
    type: 'query',
    lat: 41.7151,
    lng: 44.8271,
    label: text || 'თბილისი',
    raw: text
  };
}

module.exports = { parseMapLink };