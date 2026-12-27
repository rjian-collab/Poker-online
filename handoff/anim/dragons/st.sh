cd /home/claude/anim-elements
for e in fire wind earth; do ELEM=$e python3 render.py "$@" || exit 1; done
