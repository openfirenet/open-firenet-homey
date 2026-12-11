const modelIds = {
  RIKA: new Set([4, 13, 17, 22, 23, 25, 26, 29]),
  ANIMO: new Set([1, 5, 6]),
};

function supportsMultiAir(state, override) {
  const { stove, bridge } = state;
  return (
    bridge.firmwareVersion === '5.4.0' &&
    stove.connected === true &&
    stove.numericLink === false &&
    stove.versionProfile === 'V3' &&
    stove.mainboardVersion === '2.29' &&
    Object.hasOwn(modelIds, stove.brand) &&
    (override === true || modelIds[stove.brand].has(stove.modelId))
  );
}

function fanLevelFromSpeed(speed) {
  if (!Number.isFinite(speed)) return null;
  const level = Math.round(speed * 5);
  return level >= 1 && level <= 5 && Math.abs(speed - level / 5) < 1e-9
    ? level
    : null;
}

module.exports = { supportsMultiAir, fanLevelFromSpeed };
