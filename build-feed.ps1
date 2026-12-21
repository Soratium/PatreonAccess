param([Parameter(Mandatory)][string]$Archive,[Parameter(Mandatory)][string]$Output)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression
$z=[IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $Archive).Path)
$wr=$z.GetEntry('archive/data.warc.gz').Open()
if(!$wr.CanSeek){
 $temporary=[IO.MemoryStream]::new()
 try{$wr.CopyTo($temporary)}finally{$wr.Dispose()}
 $temporary.Position=0
 $wr=$temporary
}
$utf=[Text.Encoding]::UTF8
$lat=[Text.Encoding]::Latin1
$nl=[string][char]13+[char]10+[char]13+[char]10
function Read-Body($rec) {
 $null=$wr.Seek([long]$rec.offset,[IO.SeekOrigin]::Begin)
 $buf=[byte[]]::new([int]$rec.length);$null=$wr.ReadAtLeast($buf,$buf.Length,$false)
 $mem=[IO.MemoryStream]::new($buf)
 $gz=[IO.Compression.GZipStream]::new($mem,[IO.Compression.CompressionMode]::Decompress)
 $out=[IO.MemoryStream]::new()
 try {
  $gz.CopyTo($out);$bytes=$out.ToArray()
  $s=$lat.GetString($bytes)
  $i=$s.IndexOf($nl);if($i -lt 0){return}
  $j=$s.IndexOf($nl,$i+4);if($j -lt 0){return}
  $h=$s.Substring($i+4,$j-$i-4)
  $len=$bytes.Length-$j-4
  if($h -match '(?im)^Content-Length:\s*(\d+)\s*$' -and [long]$Matches[1] -le $len){$len=[int]$Matches[1]}
  elseif($len -ge 4 -and $s.EndsWith($nl)){$len-=4}
  $body=[byte[]]::new($len)
  [Array]::Copy($bytes,$j+4,$body,0,$len)
  return ,$body
 }finally{$gz.Dispose();$out.Dispose();$mem.Dispose()}
}
function Static-Url($candidate) {
 try{$u=[uri]$candidate;if($u.IsAbsoluteUri -and $u.Scheme -eq 'https' -and $u.Host.EndsWith('.patreonusercontent.com')){return $u.GetLeftPart([UriPartial]::Path)}}catch{}
 return $null
}
function Find-Urls($x) {
 if($x -is [string]){if($x.StartsWith('https://')){$x};return}
 if($x -is [Collections.IDictionary]){foreach($v in $x.Values){Find-Urls $v};return}
 if($x -is [System.Collections.IEnumerable]){foreach($v in $x){Find-Urls $v}}
}
function Text-Node($x) {
 if($null -eq $x){return ''}
 if($x -is [Collections.IDictionary]){
  if($x.type -eq 'hardBreak'){return [string][char]10}
  if($x.type -eq 'listItem') {return ('• '+ (($x.content | ForEach-Object {Text-Node $_}) -join '').Trim()+[char]10)}
  if($x.type -eq 'text' -and $x.text -is [string]){return [string]$x.text}
  if($x.content){$v=($x.content|ForEach-Object {Text-Node $_}) -join '';if($x.type -in @('paragraph','heading','blockquote','codeBlock')){return $v+[char]10+[char]10};return $v}
  return ''
 }
 if($x -is [Collections.IEnumerable] -and $x -isnot [string]){return ($x|ForEach-Object {Text-Node $_}) -join ''}
 return ''
}
function Text-Post($attr) {
 if($attr.content_json_string){
  try{
   $source=$attr.content_json_string
   if($source -is [string]){$source=$source|ConvertFrom-Json -AsHashtable -Depth 100}
   $body=(Text-Node $source).Trim()
   if($body){return @{kind='body';text=$body}}
  }catch{}
 }
 foreach($k in @('cleaned_teaser_text','content_teaser_text')){
  $s=$attr[$k]
  if($s -is [string] -and $s.Trim()){return @{kind='excerpt';text=$s.Trim()}}
 }
 return @{kind='none';text=''}
}
function Kind-Image([byte[]]$b) {
 if($b.Length -lt 16){return}
 if($b[0] -eq 255 -and $b[1] -eq 216 -and $b[2] -eq 255){return 'jpg'}
 if($b[0] -eq 137 -and $b[1] -eq 80 -and $b[2] -eq 78 -and $b[3] -eq 71){return 'png'}
 $head=$lat.GetString($b,0,16)
 if($head.StartsWith('GIF87a') -or $head.StartsWith('GIF89a')){return 'gif'}
 if($head.StartsWith('RIFF') -and $head.Substring(8,4) -eq 'WEBP'){return 'webp'}
 if($head.Substring(4,8) -match '^ftyp(avi[fs])$'){return 'avif'}
}
$root=New-Item -ItemType Directory -Path $Output -Force
$dest=New-Item -ItemType Directory -Path (Join-Path $root.FullName 'media') -Force
$posts=@{};$media=@{};$urls=@{};$archiveRows=0
try{
 $ix=$z.GetEntry('indexes/index.cdx.gz')
 $r=[IO.StreamReader]::new([IO.Compression.GZipStream]::new($ix.Open(),[IO.Compression.CompressionMode]::Decompress))
 try{
  while(($line=$r.ReadLine()) -ne $null){
   $pos=$line.IndexOf('{');if($pos -lt 0){continue}
   try{$rec=$line.Substring($pos)|ConvertFrom-Json -AsHashtable;$u=[uri]$rec.url}catch{continue}
   if(!$u.IsAbsoluteUri -or [string]$rec.status -ne '200'){continue}
   if($rec.mime -match '^image/' -and $u.Host.EndsWith('.patreonusercontent.com')){
    $key=Static-Url $rec.url
    if($key -and (!$urls.ContainsKey($key) -or [long]$rec.length -gt [long]$urls[$key].length)){$urls[$key]=$rec}
   }
   if($u.Host -ne 'www.patreon.com' -or $u.AbsolutePath -notmatch '^/api/(?:campaigns/\d+/)?posts$'){continue}
   $b=Read-Body $rec
   if(!$b){continue}
   try{$j=$utf.GetString($b).Trim()|ConvertFrom-Json -AsHashtable -Depth 100}catch{continue}
   $archiveRows++
   foreach($obj in $j.included){
    if($obj.type -notin @('media','primary-image')){continue}
    $k="$($obj.type)/$($obj.id)"
    if(!$media.ContainsKey($k)){$media[$k]=[Collections.Generic.List[string]]::new()}
    foreach($im in (Find-Urls @($obj.attributes.image_urls,$obj.attributes.url,$obj.attributes.large_url,$obj.attributes.image))){
     $path=Static-Url $im
     if($path -and !$media[$k].Contains($path)){$media[$k].Add($path)}
    }
   }
   foreach($p0 in $j.data){
    if($p0.type -ne 'post' -or [string]$p0.id -notmatch '^\d+$' -or !$p0.attributes.title){continue}
    $body=Text-Post $p0.attributes
    $k=[string]$p0.id
    if(!$posts.ContainsKey($k)){
     $posts[$k]=@{id=$k;published=[string]$p0.attributes.published_at;title=[string]$p0.attributes.title;body=$body;groups=[Collections.Generic.List[object]]::new();groupKeys=[Collections.Generic.HashSet[string]]::new()}
    }elseif(($posts[$k].body.kind -ne 'body' -and $body.kind -eq 'body') -or ($posts[$k].body.kind -eq $body.kind -and $posts[$k].body.text.Length -lt $body.text.Length)){$posts[$k].body=$body}
    $post=$posts[$k]
    foreach($rel in @('primary_image','images','media','attachments_media','custom_thumbnail_media')){
     foreach($ref in @($p0.relationships[$rel].data)){
      if($ref.type -notin @('media','primary-image') -or [string]$ref.id -notmatch '^\d+$'){continue}
      $ik="$($ref.type)/$($ref.id)"
      if($post.groupKeys.Add($ik)){$post.groups.Add(@{kind='relation';data=$ik})}
     }
    }
    $candidates=@(Find-Urls @($p0.attributes.image,$p0.attributes.thumbnail) | ForEach-Object {Static-Url $_} | Where-Object {$_} | Select-Object -Unique)
    if($candidates.Count -and $post.groupKeys.Add('native-cover')){$post.groups.Add(@{kind='direct';data=$candidates})}
   }
  }
 }finally{$r.Dispose()}
 $result=[Collections.Generic.List[object]]::new();$written=@{}
 foreach($p1 in ($posts.Values|Sort-Object -Property @{Expression='published';Descending=$true},@{Expression='id';Descending=$true})){
  $links=[Collections.Generic.List[string]]::new()
  foreach($g in $p1.groups){
   $choices=if($g.kind -eq 'direct'){@($g.data)}elseif($media.ContainsKey($g.data)){@($media[$g.data])}else{@()}
   $available=@($choices|Where-Object {$_ -and $urls.ContainsKey($_)}|Sort-Object -Property @{Expression={ [long]$urls[$_].length };Descending=$true})
   foreach($c in $available){
    if($written.ContainsKey($c)){$file=$written[$c]}else{
     $raw=Read-Body $urls[$c]
     if(!$raw){continue}
     $ext=Kind-Image $raw
     if(!$ext){continue}
     $hex=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($raw)).ToLowerInvariant()
     $file="media/$hex.$ext"
     $p2=Join-Path $root.FullName $file
     if(!(Test-Path -LiteralPath $p2)){[IO.File]::WriteAllBytes($p2,$raw)}
     $written[$c]=$file
    }
    if(!$links.Contains($file)){$links.Add($file)}
    break
   }
  }
  $result.Add(@{id=$p1.id;title=$p1.title;published=$p1.published;body=$p1.body;images=$links.ToArray()})
 }
 if($archiveRows -lt 4 -or $result.Count -lt 60 -or $written.Count -lt 1){throw "Incomplete index: $archiveRows/$($result.Count)/$($written.Count)"}
 $outputData=@{version=1;posts=$result.ToArray();source='WACZ';capturedResponses=$archiveRows}
 [IO.File]::WriteAllText((Join-Path $root.FullName 'feed.json'),($outputData|ConvertTo-Json -Depth 20 -Compress),$utf)
 [pscustomobject]@{posts=$result.Count;withBody=@($result|Where-Object {$_.body.kind -eq 'body'}).Count;withExcerpt=@($result|Where-Object {$_.body.kind -eq 'excerpt'}).Count;withImages=@($result|Where-Object {$_.images.Count}).Count;localAssets=@(Get-ChildItem -LiteralPath $dest.FullName -File).Count}|ConvertTo-Json -Compress
}finally{$wr.Dispose();$z.Dispose()}

