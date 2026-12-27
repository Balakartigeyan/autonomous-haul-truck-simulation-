#!/bin/sh
# Rebuilds every data set from fixed seeds. About 30 minutes on two cores. Usage: sh lidar/make_data.sh [folder]
D=${1:-lidar/data}; cd "$(dirname "$0")/.."
{ for c in dry dust heavy rain fog storm; do echo "120 11 $c train"; echo "120 12 $c train"; echo "60 21 $c train"; done
  echo "60 13 empty train"; echo "60 13 emptydust train"
  echo "400 900 dry test"; for c in dust heavy rain fog storm dirty half tilt crouch dog pose empty emptydust; do echo "200 900 $c test"; done; } |
xargs -P2 -I{} sh -c "node lidar/frames.js $D {}"
