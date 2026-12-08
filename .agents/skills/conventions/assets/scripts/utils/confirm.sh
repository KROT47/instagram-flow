#!/bin/sh
echo "Type 'yes' to confirm: \c"
read input
if [ "$input" != "yes" ]; then
  echo Aborted
  exit 1
fi
