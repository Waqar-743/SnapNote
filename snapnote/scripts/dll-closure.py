"""Print the DLLs a Windows program loads from its own folder.

Usage: python dll-closure.py path/to/program.exe

Follows the import and delay-import tables of the program and of every DLL
it pulls in from the same folder. System DLLs (kernel32, msvcrt, ...) are not
in that folder and are skipped. Used to bundle only the Tesseract DLLs that
OCR needs instead of the whole install, which also carries the much larger
training-tool libraries.
"""

import struct
import sys
from pathlib import Path


def imports(path):
    data = path.read_bytes()
    pe = struct.unpack_from("<I", data, 0x3C)[0]
    if data[pe : pe + 4] != b"PE\0\0":
        raise ValueError(f"{path.name} is not a PE file")
    sections, optional_size = struct.unpack_from("<H12xH", data, pe + 6)
    optional = pe + 24
    magic = struct.unpack_from("<H", data, optional)[0]
    directories = optional + (112 if magic == 0x20B else 96)  # PE32+ or PE32
    table = optional + optional_size
    spans = [struct.unpack_from("<8xIIII", data, table + 40 * i) for i in range(sections)]

    def offset(rva):
        for virtual_size, address, raw_size, raw_pointer in spans:
            if address <= rva < address + max(virtual_size, raw_size):
                return rva - address + raw_pointer
        raise ValueError(f"{path.name}: address {rva:#x} is outside every section")

    def name(rva):
        start = offset(rva)
        return data[start : data.index(b"\0", start)].decode("ascii")

    found = []
    # Directory 1 holds 20-byte import descriptors (name at +12); directory 13
    # holds 32-byte delay-load descriptors (name at +4). Both end with zeros.
    for index, size, field in ((1, 20, 12), (13, 32, 4)):
        rva = struct.unpack_from("<I", data, directories + 8 * index)[0]
        if not rva:
            continue
        entry = offset(rva)
        while any(data[entry : entry + size]):
            found.append(name(struct.unpack_from("<I", data, entry + field)[0]))
            entry += size
    return found


def closure(program):
    folder = {p.name.lower(): p for p in program.parent.iterdir() if p.suffix.lower() == ".dll"}
    needed, queue = set(), [program]
    while queue:
        for dll in imports(queue.pop()):
            local = folder.get(dll.lower())
            if local and local.name not in needed:
                needed.add(local.name)
                queue.append(local)
    return sorted(needed)


if __name__ == "__main__":
    print("\n".join(closure(Path(sys.argv[1]))))
