#!/bin/bash
# Stands in for ssh in the tests: the host is this machine, with another home folder mounted over the same path.
while [ $# -gt 0 ]; do
  case $1 in -o) shift 2 ;; -*) shift ;; *) break ;; esac
done
[ "$1" = unreachable ] && { echo "ssh: connect to host unreachable port 22: Connection refused" >&2; exit 255; }
shift
exec unshare -Urm bash -c 'mount --bind "$REMOTE" "$HOME" && cd "$HOME" && exec bash -c "$1"' _ "$*"
