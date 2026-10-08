const https = require('node:https');

const BASE_URL = 'api.mercadolibre.com';
const AUTH_URL = 'auth.mercadolibre.com.do';

function httpRequest(host, path, method = 'GET', body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: host,
      path,
      method,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'ML-Publisher/1.0',
        ...headers,
      },
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (res.statusCode >= 400) {
            reject(new Error(parsed.message || `HTTP ${res.statusCode}`));
          } else {
            resolve(parsed);
          }
        } catch {
          reject(new Error(`Invalid JSON response: ${data}`));
        }
      });
    });

    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function exchangeCodeForToken(code) {
  const body = {
    grant_type: 'authorization_code',
    client_id: process.env.ML_CLIENT_ID,
    client_secret: process.env.ML_CLIENT_SECRET,
    code,
    redirect_uri: process.env.ML_REDIRECT_URI,
  };

  return httpRequest(AUTH_URL, '/oauth/token', 'POST', body);
}

async function refreshAccessToken(refreshToken) {
  return httpRequest(AUTH_URL, '/oauth/token', 'POST', {
    grant_type: 'refresh_token',
    client_id: process.env.ML_CLIENT_ID,
    client_secret: process.env.ML_CLIENT_SECRET,
    refresh_token: refreshToken,
  });
}

async function getUserInfo(accessToken) {
  return httpRequest(BASE_URL, '/users/me', 'GET', null, {
    Authorization: `Bearer ${accessToken}`,
  });
}

async function publishItem(propertyData, accessToken) {
  const itemData = {
    title: propertyData.title,
    category_id: 'MLC1384', // Categoría inmuebles - República Dominicana
    price: propertyData.price,
    currency_id: 'DOP',
    description: propertyData.description,
    pictures: propertyData.images.map(url => ({ url })),
    location: {
      address_name: propertyData.location?.address || '',
      city_name: propertyData.location?.city || '',
      province_name: propertyData.location?.province || '',
    },
    attributes: buildAttributes(propertyData),
  };

  return httpRequest(BASE_URL, '/items', 'POST', itemData, {
    Authorization: `Bearer ${accessToken}`,
  });
}

function buildAttributes(propertyData) {
  const attrs = [];

  if (propertyData.bedrooms) {
    attrs.push({
      id: 'BEDROOMS',
      value_name: String(propertyData.bedrooms),
    });
  }

  if (propertyData.bathrooms) {
    attrs.push({
      id: 'BATHROOMS',
      value_name: String(propertyData.bathrooms),
    });
  }

  if (propertyData.parking) {
    attrs.push({
      id: 'PARKING',
      value_name: String(propertyData.parking),
    });
  }

  if (propertyData.coveredArea) {
    attrs.push({
      id: 'HOUSE_SIZE',
      value_name: String(propertyData.coveredArea),
    });
  }

  return attrs;
}

module.exports = {
  exchangeCodeForToken,
  refreshAccessToken,
  getUserInfo,
  publishItem,
};
