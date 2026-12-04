// Yerel (Android / iOS) kutuphane baglama ayarlari. Reklam ya da satin alma kimligi verilmeyen
// derlemede bu kutuphaneler telefona hic konmaz (bkz. buildFeatures.js); uygulama kuculur.
const { ads, purchases } = require('./buildFeatures');

const off = { platforms: { android: null, ios: null } };

module.exports = {
  dependencies: {
    ...(ads ? {} : { 'react-native-google-mobile-ads': off }),
    ...(purchases ? {} : { 'react-native-purchases': off }),
  },
};
