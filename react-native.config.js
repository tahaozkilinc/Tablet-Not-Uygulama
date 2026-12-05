// Yerel (Android / iOS) kutuphane baglama ayarlari. Satin alma anahtari verilmeyen
// derlemede bu kutuphane telefona hic konmaz (bkz. buildFeatures.js); uygulama kuculur.
const { purchases } = require('./buildFeatures');

const off = { platforms: { android: null, ios: null } };

module.exports = {
  dependencies: {
    ...(purchases ? {} : { 'react-native-purchases': off }),
  },
};
