/** A number as WGSL writes a float: a whole one needs its ".0". */
export const float = (value: number) => (Number.isInteger(value) ? value.toFixed(1) : String(value));
