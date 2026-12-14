@echo off
rem Signe l'application Android Kilometrage avec TA cle (la meme que Valtera).
rem Dans ce dossier : kilometrage-unsigned-aligned.apk, apksigner.jar, ce fichier, et ton fichier keystore (.keystore ou .jks).
rem Le mot de passe est demande par apksigner : il n'est enregistre nulle part.
setlocal
cd /d "%~dp0"
where java >nul 2>nul
if errorlevel 1 (
  echo Java n'est pas installe sur ce PC. Installe "Temurin 17" ^(adoptium.net^) puis relance ce fichier.
  pause
  exit /b 1
)
set KS=
for %%f in (*.keystore *.jks) do if not defined KS set KS=%%f
if not defined KS (
  echo Copie dans ce dossier le fichier keystore que tu as utilise pour Valtera ^(ex. android.keystore^), puis relance.
  pause
  exit /b 1
)
echo Cle : %KS%
echo Tape le mot de passe du keystore quand il est demande ^(rien ne s'affiche pendant la saisie^).
java -jar apksigner.jar sign --ks "%KS%" --out Kilometrage.apk kilometrage-unsigned-aligned.apk
if errorlevel 1 (
  echo La signature n'a pas marche ^(mot de passe ou cle^). Rien n'a ete modifie.
  pause
  exit /b 1
)
java -jar apksigner.jar verify --print-certs Kilometrage.apk | findstr /C:"SHA-256"
echo.
echo C'est pret : Kilometrage.apk ^(a envoyer sur le telephone et a installer^).
echo La ligne SHA-256 ci-dessus doit commencer par 1357e32e1d39 et finir par 2ea912ba ^(la meme cle que Valtera^).
pause
