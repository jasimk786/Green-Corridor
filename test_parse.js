const junctionsData = [
  {
    "junction_id": "001",
    "name": "Mission Hospital",
    "area": "mission hospital",
    "activation_radius_m": 500,
    "active": true,
    "approaches": {
      "north": {
        "signal_id": "0001",
        "latitude": 12.285766,
        "longitude": 76.643043
      },
      "east": {
        "signal_id": "0002",
        "latitude": 12.285674,
        "longitude": 76.643117
      }
    },
    "_id": "6ac25cac2c6d48a187bddff7"
  }
];

const items = [];
const lat = 12.0;
const lng = 76.0;

function haversineKm(lat1, lon1, lat2, lon2) { return 1; }

junctionsData.forEach((j) => {
  Object.entries(j.approaches || {}).forEach(([key, appr]) => {
    const aLat = Number(appr.latitude);
    const aLng = Number(appr.longitude);
    if (Number.isFinite(aLat) && Number.isFinite(aLng)) {
      items.push({
        id: `${j._id || j.id || j.junction_id}-${key}`,
        name: `${j.name || j.junction_id} (${key})`,
        latitude: aLat,
        longitude: aLng,
        distance: haversineKm(lat, lng, aLat, aLng),
        status: 'red',
      });
    }
  });
});
console.log(items);
