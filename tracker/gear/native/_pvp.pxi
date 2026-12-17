# PvP uses an independent five-set representation. The ordinary four-role
# candidate's buffers are deliberately never used by this expansion.
def pvp_extensions(const long long[::1] carried, const long long[:,::1] options,
                   int smallest, int capacity):
    """Return indices passing the exact shared inventory endpoint bound."""
    cdef Py_ssize_t n = carried.shape[0], i, j, k
    cdef int worn, count
    cdef long long item
    if n > 44 or options.shape[1] != 11 or not (0 <= smallest <= 11 and 0 <= capacity <= 28):
        raise ValueError("Invalid PvP inventory dimensions")
    out = []
    with cython.boundscheck(True):
        for i in range(options.shape[0]):
            worn = 0
            count = <int>n
            for j in range(11):
                item = options[i,j]
                if not item:
                    continue
                worn += 1
                for k in range(n):
                    if carried[k] == item:
                        break
                else:
                    count += 1
            if count - min(worn, smallest) <= capacity:
                out.append(i)
    return out
