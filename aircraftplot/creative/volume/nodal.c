// Original TET4 kernel plus the imported nodal load interface. Isolate
// that extension so archived solver binaries stay byte-reproducible.
#define NODAL_LOADS 1
#include "kernel.c"
