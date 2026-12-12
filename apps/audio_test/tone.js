'use strict';
const zlib=require('zlib');
const MP3='eNrt1W1MU1ccBvBzubdv0AIKQnEKRdEBIt4y1KJVWoWtYkGMAQQRmJBSUGFmuDFkcEGZDIiBCqSSTeuWMQLxjSEYcPF2dYKACgzEbB2CghaYrow5Xxg945o4c/dK921J/x/Ol/PLSc7J8+TASY/LAABUNrMAuTQ0+DVfIY5H/GFebsAZv/iFj/i7ofvXzfQpZvoSM/0ZM32PmV5v8Rb/v/YTSjZ4grqh63fQPNnnht6BxiAC5RdLiUDjyk2OXA97FM0jRVGwGOwdaq2k+YJWeFfee1ClPArhiaDvOy6Z3EKhqYLIgY+P1L3zdUzPIQPNh12u35qYyX1b2Hnfc+Ohu/yBbZ46gX1awpKlycZs1cNHvtGBNO8kyoxc+7glBPaWlcWuJnElU0Ia16JsIOY6soxCpZBsp3n/DrSPo8E+KMUTGKRW8ipCAF4VL4S/zxWaiuqeVb5Vv4TmtcfB4cF1CfxEBUKiCqwGZc7FFytURg5hO4ptEezTcKx/94hk5n3C2fyuqKvBEMKpyUd100qHXaXMG8hUDHP7WWsbHEN0TMpD+6EUA1JeA/BTwk6V7uGuuwF+9h2JDnOxkkUsXIDMc44NSIePw9711kHKD/DURUnuagMqnrzRfGbLlhW1RRv2XylU21+xGvTBmNvYyhI/4PuFXbmfdA7l23mDWUHIzUwgZXhluCSFYDX+bizBUzjdNzKu18Wcijk9WbH5ikwcu4DhQPnzvGNWOPh8TFOCkeFkOKskJYp98+J2u6vSFd5x4pXnmifG5jc0XKhkbNzqTPmTPFnOjL+gmfY2KRSK1BqVRPbRj7X1acc+WZo7Z8gn2anMJXp58Kirj7yB8kd423PEoL9Rk5+fFxzxV58MPZ8HZu4rATcaNLPMczJHli8Hq1QfztInmdmXw//qf16mJ6SpYfM2JFO+9oWHrTtUIg9hHogu+/Q2fFIKHuhPrOkmhCAAAZtfgfDpiVzKX3vhh6qUfb7xBwUKmBXRb7pU9VA0VBHrVZ3ibuBMHXCOEAFGJy2fANSQ2b7yhHJxvyhQvgbRNy9FgWt5+067tuTbY+/t3fPDMM3P3+TTtDvkevV+t1/4pYMSQJ4Vf5VwtnXiojG0a8S4Tr5Mi9P7foEltyL5jbXc62+OBzBNt2E3hM9q+8t+mh4LsAkDwCuf5j3DXRKyJlomPNTFBchBgbvaiRgiCCyPcHGMzniQuiM+HdL6MtKcC5t163e+7xITh0owko2VMLQYORjIdX4im6zsbevOfN4XW/tvg5AiA9BJMrQ43xFUOyzPOaN0msqF8RCOZ9XVNoZ2JenJ7jcK0ig/anfrtAwZMCLLrURAwGdi2jb+YhuNclWcW85c9sZvOOQ2RNIwJme6LyymfCe3q1IEWNmF174Dx0PTI65nrBr2G95F1H82D1fYVFnl3Vu4Gt9wFC8MXculfAvXeBwHIFuWj2tYUQPJ/C6+b2PvPQQ9ifhUNkF4Xx/4IPKW96/7Wl13P88DD1DnNxd678k5759a1VJ/R+tdUd20CAo4HdiC3or1XBe1kkc4cvZLKX+Mp66SI5EGZLf1tFxXPxBZXS3yTBN8yTA9D+af8llgq+wJRwoMyCzznGYrO9eG3CJn66PM7EuWmf5jMz1p+a8t3uIt/j/7l2Px/zy/Ace+mTI=';
function wav(){
    const rate=44100,n=rate*3,b=Buffer.alloc(44+n*4);
    b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);
    b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*4,28);
    b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*4,40);
    for(let i=0;i<n;i++){
        const t=i/rate,u=t<1.6?t-.9:t-1.6;
        if(u<0||u>=.14)continue;
        const a=.15*Math.min(1,u/.012,(.14-u)/.022);
        const sample=Math.round(32767*a*Math.sin(2*Math.PI*(t<1.6?880:1120)*t));
        b.writeInt16LE(sample,44+i*4);b.writeInt16LE(sample,46+i*4);
    }
    return b;
}
function clip(format){return format==='mp3'?zlib.inflateSync(Buffer.from(MP3,'base64')):wav();}
module.exports={clip,wav};
