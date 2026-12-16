package main

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"crypto/subtle"
	"encoding/base32"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"golang.org/x/crypto/bcrypt"
	"golang.org/x/crypto/scrypt"
	"strings"
)

var b64 = base64.RawURLEncoding

func (a *app) passwordHash(password string) (string, error) {
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	dk, err := scrypt.Key([]byte(password+"\x00"+hex.EncodeToString(a.pepper)), salt, 32768, 8, 1, 64)
	if err != nil {
		return "", err
	}
	return "scrypt$32768$8$1$" + b64.EncodeToString(salt) + "$" + b64.EncodeToString(dk), nil
}

func (a *app) passwordOK(hash, password string) bool {
	if strings.HasPrefix(hash, "$2") {
		return len(password) <= 72 && bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) == nil
	}
	rest, ok := strings.CutPrefix(hash, "scrypt$32768$8$1$")
	if !ok {
		return false
	}
	s, d, _ := strings.Cut(rest, "$")
	salt, e := b64.DecodeString(s)
	if e != nil || len(salt) != 16 {
		return false
	}
	expected, e := b64.DecodeString(d)
	if e != nil || len(expected) != 64 {
		return false
	}
	dk, e := scrypt.Key([]byte(password+"\x00"+hex.EncodeToString(a.pepper)), salt, 32768, 8, 1, 64)
	return e == nil && subtle.ConstantTimeCompare(expected, dk) == 1
}

func (a *app) gcm() (cipher.AEAD, error) {
	block, err := aes.NewCipher(a.totpKey)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

func (a *app) newSecret() (string, string, error) {
	g, err := a.gcm()
	if err != nil {
		return "", "", err
	}
	raw := make([]byte, 20)
	iv := make([]byte, g.NonceSize())
	if _, err = rand.Read(raw); err != nil {
		return "", "", err
	}
	if _, err = rand.Read(iv); err != nil {
		return "", "", err
	}
	secret := base32.StdEncoding.EncodeToString(raw)
	data := g.Seal(nil, iv, []byte(secret), nil)
	end := len(data) - g.Overhead()
	return secret, b64.EncodeToString(iv) + "." + b64.EncodeToString(data[end:]) + "." + b64.EncodeToString(data[:end]), nil
}

func (a *app) decryptSecret(value string) ([]byte, error) {
	g, err := a.gcm()
	if err != nil {
		return nil, err
	}
	parts := strings.Split(value, ".")
	if len(parts) != 3 {
		return nil, errors.New("invalid secret")
	}
	var decoded [3][]byte
	for i, v := range parts {
		decoded[i], err = b64.DecodeString(v)
		if err != nil {
			return nil, err
		}
	}
	if len(decoded[0]) != g.NonceSize() || len(decoded[1]) != g.Overhead() {
		return nil, errors.New("invalid secret")
	}
	secret, err := g.Open(nil, decoded[0], append(decoded[2], decoded[1]...), nil)
	if err != nil {
		return nil, err
	}
	return base32.StdEncoding.DecodeString(string(secret))
}

// RFC 6238, SHA-1 with a 30-second time step and six digits.
func totpStep(key []byte, code string, now int64) int64 {
	for _, step := range []int64{now / 30000, now/30000 - 1, now/30000 + 1} {
		if step < 0 {
			continue
		}
		mac := hmac.New(sha1.New, key)
		mac.Write(binary.BigEndian.AppendUint64(nil, uint64(step)))
		sum := mac.Sum(nil)
		offset := sum[len(sum)-1] & 15
		expected := fmt.Sprintf("%06d", (binary.BigEndian.Uint32(sum[offset:])&0x7fffffff)%1000000)
		if hmac.Equal([]byte(expected), []byte(code)) {
			return step
		}
	}
	return -1
}
