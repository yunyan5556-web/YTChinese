function poetic(v,i=0){
  const n=v.voiceName;
  if(/Yaoyao/i.test(n))return '瑶台晓月';
  if(/Huihui/i.test(n))return '清荷微露';
  if(/Kangkang/i.test(n))return '青山远岫';
  if(/Google/.test(n))return /TW|臺灣|台湾/i.test(v.lang+n)?'海峡晚风':'云水清音';
  return ['烟波','鹤鸣','墨竹','晴雪','江月','听泉','碧落','流云','寒梅','兰亭'][i%10]+['初照','入梦','拂晓','归舟','清吟'][Math.floor(i/10)%5];
}
