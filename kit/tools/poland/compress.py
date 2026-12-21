from pathlib import Path
import sys, zlib, struct
p = Path(sys.argv[1])
b = p.read_bytes()
if not b.startswith(b'SLIP'):
    raise ValueError('Expected SLIP')
chunks = [zlib.compress(b[i:i+65536], 9) for i in range(0, len(b), 65536)]
p.write_bytes(b'SLZ1' + struct.pack('<I', len(b)) + b''.join(struct.pack('<I', len(c)) for c in chunks) + b''.join(chunks))
