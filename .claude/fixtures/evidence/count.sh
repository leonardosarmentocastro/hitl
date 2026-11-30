#!/bin/sh
# FIXTURE for the evidence agent's dry run. Prints the number of words in $1.
printf '%s' "$1" | tr -cd ' ' | wc -c | awk '{ print $1 + 1 }'
