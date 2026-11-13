import * as Location from 'expo-location';

/**
 * Calculates distance between two GPS coordinates in meters using Haversine formula
 */
export function getDistanceMeters(lat1, lon1, lat2, lon2) {
  if (!lat1 || !lon1 || !lat2 || !lon2) return 999999;
  
  const R = 6371000; // Earth radius in meters
  const dLat = (lat2 - lat1) * (Math.PI / 180);
  const dLon = (lon2 - lon1) * (Math.PI / 180);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * (Math.PI / 180)) *
      Math.cos(lat2 * (Math.PI / 180)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

/**
 * Check if the user is inside the allowed geofence radius
 */
export function isWithinGeofence(userLat, userLng, officeLat, officeLng, radiusMeters = 50) {
  const distance = getDistanceMeters(userLat, userLng, officeLat, officeLng);
  return {
    within: distance <= radiusMeters,
    distance,
    allowedRadius: radiusMeters,
  };
}

/**
 * Requests location permissions and fetches high accuracy GPS position
 */
export async function getCurrentGPSLocation() {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') {
    throw new Error('Location permission is required for attendance verification.');
  }

  const location = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.High,
  });

  let address = null;
  try {
    const [geo] = await Location.reverseGeocodeAsync({
      latitude: location.coords.latitude,
      longitude: location.coords.longitude,
    });
    if (geo) {
      address = [geo.name, geo.street, geo.city, geo.region].filter(Boolean).join(', ');
    }
  } catch (e) {
    // Reverse geocode can fail if offline or rate-limited; lat/lng still available
  }

  return {
    latitude: location.coords.latitude,
    longitude: location.coords.longitude,
    accuracy: location.coords.accuracy,
    address: address || `${location.coords.latitude.toFixed(5)}, ${location.coords.longitude.toFixed(5)}`,
  };
}
