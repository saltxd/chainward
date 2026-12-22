#!/bin/zsh
# Encodes the home page's pictures and loops from the masters (kept outside the repo).
#   scripts/story/encode-media.sh <folder with the masters>
# Every clip is silent and loops without a visible seam. Near-black film bands easily, so
# H.264 gets aq-mode 3 (bits go to the dark parts) and AV1 is 10-bit.
set -euo pipefail
src=${1:?folder with the masters}
out=${0:A:h}/../../public/story
mkdir -p $out

pic() { # master, name, quality
  cwebp -quiet -q $3 -m 6 -sharp_yuv $src/$1 -o $out/$2.webp
  cwebp -quiet -q $3 -m 6 -sharp_yuv -resize 960 0 $src/$1 -o $out/$2-960.webp
}
clip() { # input options + file, filter, name, h264 crf, av1 crf
  local -a in=(${(z)1})
  ffmpeg -v error -y ${in[@]} -filter_complex "$2,format=yuv420p[v]" -map '[v]' -an -c:v libx264 -preset slow -crf $4 \
    -x264-params aq-mode=3:aq-strength=1.1 -movflags +faststart $out/$3.mp4
  ffmpeg -v error -y ${in[@]} -filter_complex "$2,format=yuv420p10le[v]" -map '[v]' -an -c:v libsvtav1 -preset 5 -crf $5 \
    -svtav1-params film-grain=8 $out/$3.webm
}
# A clip that keeps moving loops by dissolving its last second into its first.
dissolve() { # start, end, fade
  local len=$(( $2 - $1 ))
  print -r -- "[0:v]split[a][b];[a]trim=$(( $1 + $3 )):$2,setpts=PTS-STARTPTS[m];[b]trim=$1:$(( $1 + $3 )),setpts=PTS-STARTPTS[h];[m][h]xfade=transition=fade:duration=$(( $3 - 0.04 )):offset=$(( len - 2 * $3 + 0.04 ))"
}

want=${2:-all}
if [[ $want == all || $want == pics ]]; then
  pic ring-still.jpg ring 80 & pic crowd-still.jpg crowd 78 & pic puppet-still.jpg puppet 78 &
  pic money-still.jpg money 80 & pic wall-still.jpg wall 78 & pic people-still.jpg people 82 &
  # The posters are the first frames of their clips, so nothing jumps when the film starts.
  ffmpeg -v error -y -i $src/queue-loop.mkv -frames:v 1 $out/_q.png && cwebp -quiet -q 84 -m 6 -sharp_yuv $out/_q.png -o $out/queue.webp && rm $out/_q.png &
  ffmpeg -v error -y -i $src/scissors-cut-15s.mp4 -frames:v 1 $out/_s.png && cwebp -quiet -q 82 -m 6 -sharp_yuv $out/_s.png -o $out/scissors.webp && rm $out/_s.png &
  wait
fi
[[ $want == all || $want == queue ]] && clip "-i $src/queue-loop.mkv" "[0:v]null" queue 23 32
# The cut: the page plays it forward in three parts (AskForm), it never seeks.
[[ $want == all || $want == scissors ]] && clip "-i $src/scissors-cut-15s.mp4" "[0:v]trim=0:11,setpts=PTS-STARTPTS" scissors 24 34
[[ $want == all || $want == crowd ]] && clip "-i $src/crowd-look-15s.mp4" "$(dissolve 5 15 1.2)" crowd 25 36
ls -la $out
