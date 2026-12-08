/* esm.sh - compromise@14.21.0/src/3-three/nouns/api/isSubordinate */
var r=`
after
although
as if
as long as
as
because
before
even if
even though
ever since
if
in order that
provided that
since
so that
than
that
though
unless
until
what
whatever
when
whenever
where
whereas
wherever
whether
which
whichever
who
whoever
whom
whomever
whose
`.trim().split(`
`),h=function(e){if(e.before("#Prep$").found)return!0;if(!e.before().found)return!1;for(let t=0;t<r.length;t+=1)if(e.has(r[t]))return!0;return!1},o=h;export{o as default};
//# sourceMappingURL=isSubordinate.mjs.map