#!/bin/sh
# Rebuilds every data set from fixed seeds. About 15 minutes on two cores. Usage: sh lidar/make_data.sh [folder]
D=${1:-lidar/data}; cd "$(dirname "$0")/.."
{ for c in dry dust heavy rain fog storm; do echo "300 41 $c train"; echo "80 51 $c train"; done
  for c in debris debrisdust emptydust; do echo "300 41 $c train"; echo "80 51 $c train"; done; echo "60 41 empty train"
  echo "500 1900 dry test"; for c in dust heavy rain fog storm dirty half tilt crouch dog pose empty emptydust; do echo "300 1900 $c test"; done; } |
xargs -P2 -I{} sh -c "node lidar/frames.js $D {}"
