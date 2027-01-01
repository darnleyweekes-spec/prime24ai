export function estimate(count, minutes, rate, percent, setup, monthly) {
  if (![count,minutes,rate,percent,setup,monthly].every(v=>Number.isFinite(v)&&v>=0&&v<=1e7)
      || !Number.isInteger(count)||percent>100||minutes>1440) throw RangeError('Check values');
  const hours=count*minutes*percent/6000;
  const value=hours*rate;
  const cost=1500+setup+12*monthly;
  return {hours,value,cost,net:12*value-cost,roi:100*(12*value-cost)/cost};
}
